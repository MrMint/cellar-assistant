/**
 * The app's icon vocabulary (design-direction.md §3.4): Lucide, named by
 * *meaning* rather than by picture, so a converted file imports `Back` or
 * `Love` and a later glyph swap happens here once.
 *
 * Every react-icons name the app used before the migration maps to one of
 * these; the table is in `README.md` ("Icons"). Draw them at a 1.75 stroke — `IconButton`, the tab
 * bar and the ui/* components already do; elsewhere pass
 * `strokeWidth={ICON_STROKE}`.
 *
 * Not here, on purpose:
 * - brand marks (Google, Facebook, Discord): Lucide v1 ships no logos, and the
 *   providers' own marks are the right ones — inline SVG in SocialButtons;
 * - the six beverage glyphs: `TypeGlyph` (app/TypeChip.tsx) owns those.
 */

export type {
  LucideIcon as AppIcon,
  LucideProps as AppIconProps,
} from "lucide-react";
export {
  ArrowDown as SortDescending,
  ArrowDown,
  ArrowLeft as Back,
  ArrowLeftRight as Swap,
  ArrowUp,
  ArrowUpDown as Arrange,
  Award as Medal,
  BadgeCheck as Verified,
  Bell as Notifications,
  Bookmark as WantToTry,
  BookOpen as Recipe,
  Building2 as Business,
  CalendarDays,
  Camera,
  CameraOff,
  ChartNoAxesColumn as Leaderboard,
  Check,
  /** A recipe, as a kind of photo (Capture-Scan): never Sake's cup. */
  ChefHat as RecipeKind,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleAlert as ErrorIcon,
  CircleCheck as Success,
  CircleDashed as Unrated,
  CircleHelp as Help,
  CircleMinus as Missing,
  CircleMinus as RemoveFromList,
  Citrus as Pantry,
  ClipboardPaste as Paste,
  Clock as Time,
  CloudOff,
  Coins as Price,
  Compass as Explore,
  Crown,
  DollarSign as Money,
  Download,
  Ellipsis as More,
  Eye as Visible,
  FileText as Document,
  Filter,
  Flame as Popular,
  Flashlight,
  GlassWater as Pour,
  Globe as Public,
  GripVertical as DragHandle,
  Heart as Love,
  History,
  Hourglass as Pending,
  House as Home,
  Image as Photo,
  Images as PhotoLibrary,
  Info,
  Keyboard,
  Layers,
  LayoutList as ListView,
  Lightbulb as Idea,
  Link as CopyLink,
  List as Lists,
  ListOrdered as Ranked,
  LocateFixed as MyLocation,
  LocateOff as LocationOff,
  Lock,
  LockOpen as Unlock,
  Map as MapIcon,
  MapPin as Place,
  MapPinPlus as AddPlace,
  Martini as Cocktail,
  Maximize2 as Expand,
  MessageSquare as Comment,
  Minus as Decrease,
  Moon as DarkMode,
  Navigation as Directions,
  Pencil as Edit,
  PenLine as Write,
  Phone,
  Plus as Add,
  RefreshCw as Refresh,
  RotateCcw as Undo,
  RotateCw as Redo,
  ScanBarcode as Barcode,
  ScanLine as Scan,
  /** A menu, as a kind of photo (Capture-Scan): a page of lines. */
  ScrollText as MenuKind,
  Search,
  SearchX as NoResults,
  Send,
  Settings,
  Shapes as Category,
  Share as ShareOut,
  Share2 as Share,
  SignalLow as WeakSignal,
  Sparkles as AI,
  Star,
  Store,
  Sun as LightMode,
  ThumbsDown,
  ThumbsUp,
  Timer as Schedule,
  Trash2 as Delete,
  TrendingUp as Trending,
  TriangleAlert as Warning,
  Trophy,
  Unlink,
  Upload,
  User as Person,
  UserPlus as PersonAdd,
  UserRound as Me,
  Users as People,
  Utensils as Restaurant,
  Wand as AutoFill,
  WifiOff as Offline,
  X as Close,
} from "lucide-react";

import { createLucideIcon } from "lucide-react";

/** The stroke every app icon is drawn at (design §3.4). */
export const ICON_STROKE = 1.75;

/**
 * A cellar: shelves with bottles standing on them, the kit's glyph (kit-rules
 * tab-bar, FI-8) on the tab bar, the rail and everywhere a cellar is drawn.
 * Lucide has no shelves, so it is drawn here from the kit's path.
 */
export const Cellar = createLucideIcon("cellar-shelves", [
  ["path", { d: "M4 3v18M20 3v18", key: "sides" }],
  ["path", { d: "M4 9h16M4 15h16M4 21h16", key: "shelves" }],
  ["path", { d: "M8 9V6M11 9V5M14 15v-3M9 15v-2", key: "bottles" }],
]);
