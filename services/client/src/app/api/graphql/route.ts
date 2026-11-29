import { proxyGraphqlRequest } from "../../../lib/api/graphql-proxy.ts";

export const POST = (request: Request): Promise<Response> =>
  proxyGraphqlRequest(request);
