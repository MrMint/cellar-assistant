# Cloudflare Tunnel for Loki's web hostnames, and closing 80/443

A plan for the owner. **Every step below is "owner runs"**: nothing in this
repository changes the prod host, the router, Cloudflare or Pi-hole, and no
agent runs any of it (perf-1202 rulings L5, L8). Facts come from the
2026-12-02 performance pass (`docs/perf/2026-12-02/`: the network-edge report
and the lead's read of the Cloudflare zone). Where a vendor setting is named
from memory rather than read from that vendor's current docs, it says
**check the docs**.

Placeholders: `<zone>` is the Cloudflare zone, `<loki-lan-ip>` is Loki's LAN
address (Pi-hole runs on Loki and is the LAN resolver), `<tunnel-uuid>` is the
tunnel's id once created.

## Why

- Every request from Vercel to `cellar-api` pays Cloudflare-to-origin setup on a
  cold connection: 50-80 ms reused, **150-500 ms cold**, measured from Loki. A
  tunnel holds standing outbound connections to Cloudflare, so that setup goes
  away (expected 30-50 ms reused, 40-70 ms after idle; inferred, measure it).
- The router forwards 80 and 443 to Loki, and the origin answers anyone who
  learns the home address. With a tunnel those forwards close.

## What it looks like at the end

```
  internet ──► Cloudflare (proxied hostnames) ══ tunnel (outbound from Loki) ══► cloudflared on Loki
                                                                                   │ https://localhost:443, SNI = Host
                                                                                   ▼
  home LAN ──► Pi-hole answers <loki-lan-ip> ─────────────────────────────────► nginx-proxy :443 (unchanged)
```

- **One tunnel**, one `cloudflared` connector on Loki, carrying **all 20
  proxied web hostnames** with a **wildcard ingress** to the shared
  nginx-proxy. nginx-proxy keeps routing by `Host` exactly as today.
- Not in the tunnel: `vpn` (DNS-only, WireGuard over UDP, not 80/443) and
  `cellar-assistant` (DNS-only, Vercel). Their records do not change.
- Let's Encrypt stays: home devices that Pi-hole sends straight to nginx still
  need valid certificates. acme-companion moves from HTTP-01 (needs inbound 80)
  to DNS-01.
- The router's 80/443 forwards close **last**, after every hostname is proven
  through the tunnel.

## Order

| # | Step | Owner runs | Undo |
|---|---|---|---|
| 0 | Inventory the 20 hostnames; decide Plex's route | yes | nothing changed |
| 1 | nginx log format with timing fields (baseline) | yes | remove `LOG_FORMAT` |
| 2 | ECDSA certificates | yes | key size back, force renew |
| 3 | acme-companion to DNS-01, scoped token | yes | unset the two variables |
| 4 | Cloudflare minimum TLS 1.2 | yes | set back to 1.0 |
| 5 | Create the tunnel, start `cloudflared` (no traffic yet) | yes | stop container, delete tunnel |
| 6 | Move hostnames onto the tunnel, one at a time | yes | CNAME back to the apex |
| 7 | Pi-hole local records for the five missing names | yes | delete the records |
| 8 | Nextcloud and Plex caveats settled | yes | per caveat |
| 9 | Close 80/443 on OPNsense | yes | re-enable the two rules |

Each step is independent of the ones after it, so stopping anywhere leaves a
working edge.

---

## 0. Inventory (owner runs)

1. Cloudflare dashboard → DNS → Records → export. List every **proxied** record.
   The 2026-12-02 read found 20 web hostnames, each a proxied `CNAME` to the
   apex, and the apex a proxied `A` to the home address. Write the 20 down;
   steps 6 and 9 check against this list. Note whether the apex itself serves a
   web page: if it does, it is a 21st name for step 6.
2. Pi-hole → Local DNS → DNS Records: it answers 13 of the 20 with LAN
   addresses today and **not** `cellar-api`, `cellar-files`, `foundry`,
   `nextcloud` or `plex` (step 7 adds those).
3. Plex: Plex Web → Settings → Remote Access. Note the public port it reports.
   If remote clients reach Plex on 32400 (or another non-443 port), Plex is not
   an 80/443 question; keep that port forward and leave `plex` out of the
   tunnel or in it for the web UI only. If remote streaming goes through
   `plex.<zone>` on 443, read the Plex caveat (step 8) before step 6.
4. Note what OPNsense forwards today (Firewall → NAT → Port Forward): the
   80 and 443 rules to Loki, and any others. Only 80 and 443 change here.

Undo: nothing was changed.

## 1. nginx log format (owner runs)

So the change can be measured, and so a reused Cloudflare connection is
visible (`$connection_requests` above 1). nginx-proxy takes a custom format
from its `LOG_FORMAT` environment variable (**check the docs** for the
nginx-proxy version on Loki). In the edge stack's definition of
`nginx-proxy`, keep the current format and append the four fields:

```
LOG_FORMAT=$host $remote_addr - $remote_user [$time_local] "$request" $status $body_bytes_sent "$http_referer" "$http_user_agent" "$upstream_addr" $request_time $upstream_response_time $http_cf_ray $connection_requests
```

Recreate nginx-proxy from the edge stack. Verify:

```bash
docker exec nginx-proxy nginx -t
docker logs --since 5m nginx-proxy 2>&1 | grep cellar-api | tail -3   # ends in four new fields
```

Collect a day of lines before step 6 as the baseline.

Undo: remove `LOG_FORMAT` and recreate nginx-proxy.

## 2. ECDSA certificates (owner runs)

The origin certificate is RSA-4096 (measured: about 11 ms per full TLS
handshake at the origin); ECDSA P-256 costs under 1 ms. On the
`nginx-proxy-acme` (acme-companion) container, set the default key type
(`DEFAULT_KEY_SIZE=ec-256` on the companion; a container's own
`LETSENCRYPT_KEYSIZE` overrides it, and this repository's three containers set
none; **check the docs** for the names on the installed version), recreate it,
then:

```bash
docker exec nginx-proxy-acme /app/force_renew
echo | openssl s_client -connect localhost:443 -servername cellar-api.<zone> 2>/dev/null \
  | openssl x509 -noout -text | grep -E 'Public Key Algorithm|Not After'   # id-ecPublicKey
```

Do this before step 3 so a failure is clearly the key type, not the challenge.

Undo: set the key size back to `4096`, recreate the companion, force renew.

## 3. acme-companion to DNS-01 (owner runs)

Closing port 80 ends HTTP-01 renewals, so certificates must renew by DNS
first.

1. Cloudflare → My Profile → API Tokens → Create Token → "Edit zone DNS"
   template. Permissions: **Zone · DNS · Edit**. Zone resources: **Include ·
   Specific zone · `<zone>`**. Nothing else. Note the token and the zone id
   (zone Overview page).
2. On `nginx-proxy-acme`, set the challenge to DNS-01 with acme.sh's
   Cloudflare plugin (**check the docs**; the variables are
   `ACME_CHALLENGE=DNS-01` and `ACMESH_DNS_API_CONFIG` holding
   `{"DNS_API":"dns_cf","CF_Token":"<token>","CF_Zone_ID":"<zone id>"}` on
   current acme-companion). Keep the token in the edge stack's env file, not in
   any repository. Recreate the companion.
3. Prove it without port 80:
   ```bash
   docker exec nginx-proxy-acme /app/force_renew
   docker logs --since 10m nginx-proxy-acme 2>&1 | grep -iE 'dns_cf|error' | tail
   ```
   Every certificate renews, the log shows `dns_cf`, and no `error`.

Undo: remove the two variables, recreate the companion (back to HTTP-01, which
works while port 80 is still open), and revoke the token in Cloudflare.

## 4. Cloudflare minimum TLS 1.2 (owner runs)

Cloudflare → SSL/TLS → Edge Certificates → Minimum TLS Version → **TLS 1.2**
(today 1.0). Leave SSL mode on Full (strict).

Verify: `curl -sI --tlsv1.1 --tls-max 1.1 https://cellar-api.<zone>/healthz`
fails; the same with `--tlsv1.2` answers.

Undo: set it back to TLS 1.0.

**The edge certificate's CA is Let's Encrypt (since 2026-12-06), on purpose.**
Universal SSL was moved off Google Trust Services, whose intermediate is P-256,
so that every CA key in the chain visitors see is P-384 ahead of Chrome's
reported P-256 CA distrust in March 2027. The Free plan's dashboard has no CA
control for Universal SSL, so the setting is read and changed only through the
API (`/zones/<zone-id>/ssl/universal/settings`). Don't switch it back to Google
because the dashboard looks like the default. The check, the undo and the
token it needs are in node-red-config's `docs/reference/network.md`, "The edge
certificate is Let's Encrypt, on purpose".

## 5. Create the tunnel and start `cloudflared` (owner runs)

No traffic moves in this step.

1. Create a locally managed tunnel (on Loki, or anywhere with `cloudflared`):
   ```bash
   cloudflared tunnel login                 # browser auth to <zone>
   cloudflared tunnel create loki-edge      # prints <tunnel-uuid>, writes <tunnel-uuid>.json
   ```
   Keep the credentials file with the edge stack's secrets.
2. `config.yml` for the connector:
   ```yaml
   tunnel: <tunnel-uuid>
   credentials-file: /etc/cloudflared/<tunnel-uuid>.json
   ingress:
     # Wildcard: every hostname whose DNS points at this tunnel goes to
     # nginx-proxy, which routes by Host as it does today.
     - hostname: "*.<zone>"
       service: https://localhost:443
       originRequest:
         # SNI = the request's Host, so nginx-proxy picks the right
         # certificate and cloudflared verifies it (no noTLSVerify).
         matchSNItoHost: true
         http2Origin: true
     # Add `- hostname: <zone>` with the same settings if the apex serves a
     # page (step 0).
     - service: http_status:404
   ```
   The origin is `https`, not `http://localhost:80`: nginx-proxy redirects
   port 80 to https, and through a tunnel that redirect loops.
3. Run it as a container in the edge stack beside nginx-proxy, with
   `network_mode: host` (nginx-proxy sits on Docker's default `bridge`, which
   has no container DNS, and publishes 443 on the host), `restart:
   unless-stopped`, the image pinned by digest, and the two files mounted at
   `/etc/cloudflared`. Command: `tunnel --config /etc/cloudflared/config.yml run`.
4. Verify: Cloudflare → Zero Trust → Networks → Tunnels shows `loki-edge`
   **Healthy** with connections to two colos;
   `cloudflared tunnel ingress rule https://cellar-api.<zone>` (inside the
   container) names the wildcard rule.

Undo: stop and remove the container, `cloudflared tunnel delete loki-edge`.

## 6. Move hostnames onto the tunnel (owner runs)

For each hostname in the step 0 list, one at a time: Cloudflare → DNS → edit
the record from `CNAME <apex>` to **`CNAME <tunnel-uuid>.cfargotunnel.com`,
proxied**. (`cloudflared tunnel route dns --overwrite-dns loki-edge <name>` does
the same from the CLI.) Use explicit records, not a `*` DNS record, so nothing
moves that was not listed.

Order: one low-stakes name first, then `cellar-files`, then `cellar-api`, then
the rest; `nextcloud` and `plex` only after their caveats (step 8).

Verify each name, from off the LAN (a phone on cellular):

```bash
curl -sI https://<name>.<zone>/ | grep -iE '^HTTP|cf-ray'
```

and on Loki, its nginx log lines now come from `127.0.0.1` (the connector)
with `$connection_requests` climbing above 1. For `cellar-api`, run the §5
checks in `deploy-loki.md`. For `cellar-files`, upload a photo in the app (a
presigned PUT; the S3 signature covers `Host` and path, which the tunnel
passes through unchanged) and open it.

Caveat on client addresses: through the tunnel every request reaches nginx
from `127.0.0.1`, where today it comes from a Cloudflare edge address. The
real address is in `CF-Connecting-IP`. Requests that carry the Vercel proxy
secret are unaffected; any per-address rate limit on requests without it
(`deploy-loki.md` §2.1) becomes one bucket. If that matters, give nginx-proxy
`real_ip_header CF-Connecting-IP; set_real_ip_from 127.0.0.1;` in its global
config (**check the docs** for where nginx-proxy takes it).

Undo, per name: point the record back at `CNAME <apex>`, proxied. The router
still forwards 80/443 until step 9, so the old path works at once.

## 7. Pi-hole local records (owner runs)

Pi-hole → Local DNS → DNS Records, one `A` record each, to `<loki-lan-ip>`:

- `cellar-api.<zone>`
- `cellar-files.<zone>`
- `foundry.<zone>`
- `nextcloud.<zone>`
- `plex.<zone>`

At home those names then go straight to nginx-proxy (the step 2/3
certificates keep TLS valid). Cellar Assistant pages still come from Vercel;
the browser's image fetches and uploads to `cellar-files` stay on the LAN.

Verify from a LAN device: `dig +short cellar-files.<zone>` prints
`<loki-lan-ip>`, and the app's photos load.

Undo: delete the five records.

## 8. Nextcloud and Plex caveats (owner runs)

- **Nextcloud, 100 MB bodies.** Cloudflare's free plan rejects request bodies
  over 100 MB (HTTP 413) from off the LAN. Uploads are chunked, but make the
  chunks smaller than the cap: the web uploader's server-side chunk size, and
  the desktop client's `maxChunkSize` in `nextcloud.cfg`, both at or below
  50 MB (**check the docs** for the setting names on the installed versions).
  Verify by uploading a file over 200 MB from off the LAN. At home (step 7)
  the cap does not apply.
- **Plex, video.** Cloudflare's self-serve terms restrict serving video
  through its proxy. Keep Plex's media streams off the tunnel: let remote
  clients use Plex's own remote-access port (32400 or the one step 0 found),
  forwarded on the router as a separate rule that step 9 leaves alone, and put
  `plex.<zone>` on the tunnel only if the web UI is needed there. Verify a
  remote stream from cellular afterwards.

Undo: chunk sizes back; Plex as it was.

## 9. Close 80/443 on OPNsense (owner runs, last)

Only when every name from step 0 passes step 6's check and certificates renew
by DNS-01 (step 3).

OPNsense → Firewall → NAT → Port Forward: **disable** (not delete) the 80 and
443 rules to Loki; apply. Leave the WireGuard and any Plex rule.

Verify, from off the LAN:

```bash
nc -zv -w 5 <home address> 443     # times out or is refused
nc -zv -w 5 <home address> 80      # same
curl -sI https://cellar-api.<zone>/healthz | head -1   # still 200, via the tunnel
```

then every name in the step 0 list, the app end to end (sign in, open a
cellar, upload a photo), and `docker exec nginx-proxy-acme /app/force_renew`
once more. Re-read the timing fields from step 1 after a day and compare with
the baseline.

Undo: re-enable the two rules.

## If `cloudflared` dies

With 80/443 closed there is no fallback path from outside: the edge is down
until the connector is back. `restart: unless-stopped` covers crashes; for a
longer outage, re-enable the step 9 rules and point the records back at the
apex (step 6's undo).
