// Which artwork database IDs draw what. IDs are stored as BASE + n.
// Identified from the stock 1.1.2 database, device screenshots and the project's 2026-11 hand-themed build.

export const BASE = 229440000;
export const id = (n) => BASE + n;

// Home screen
// Wallpapers come in groups of 12, one per iPod body colour; the iPod shows the one matching its colour.
// Settings > Wallpaper lists 5 slots; a fresh install uses slot 1. The choice lives in the iPod's internal
// settings (iPodSettings.xml is only an export: edits are overwritten at boot, tested 2026-12-02).
// A custom picture goes into all 12 variants (and picker thumbnails) of slot 4, 2293-2304, which has room
// for up to 1,462 colours; the user selects it once in Settings.
// Slot 1, 2215-2226, is the solid colours: one-colour palettes, so it can only hold a solid wallpaper. A
// Solid wallpaper is written there too, so it shows on a fresh install with no setting changed.
export const WALLPAPER_GROUP = Array.from({ length: 12 }, (_, i) => id(2293 + i));   // 240x432
export const WALLPAPER_THUMBS = Array.from({ length: 12 }, (_, i) => id(2306 + i));  // 117x200, for the Settings picker
export const WALLPAPER_SOLIDS = Array.from({ length: 12 }, (_, i) => id(2215 + i));  // 240x432, one colour each
export const WALLPAPER_SOLID_THUMBS = Array.from({ length: 12 }, (_, i) => id(2228 + i));  // 117x200
export const WALLPAPER = id(2299);       // the variant the preview shows for "Stock"
export const TAP_MASK = id(2200);        // highlight drawn under a pressed icon
export const ICONS = [                   // 112x112 BGRA, in stock home-screen order
  { key: "music", label: "Music", id: id(2202) },
  { key: "videos", label: "Videos", id: id(2211) },
  { key: "fitness", label: "Fitness", id: id(2206) },
  { key: "podcasts", label: "Podcasts", id: id(2203) },
  { key: "photos", label: "Photos", id: id(2204) },
  { key: "radio", label: "Radio", id: id(2208) },
  { key: "clock", label: "Clock", id: id(2209) },
  { key: "settings", label: "Settings", id: id(2205) },
  { key: "audiobooks", label: "Audiobooks", id: id(2201) },
  { key: "itunesu", label: "iTunes U", id: id(2210) },
  { key: "voicememos", label: "Voice Memos", id: id(2207) },
];
export const BATTERY_FULL = id(1905);    // 26x13, on light title bars (on dark bars the firmware draws a white one)

// List screens (positions measured from device screenshots)
export const STATUS_STRIP = id(1879);    // 1x27 gradient, stretched across the title bar
export const LIST_BG = id(1882);         // 240x405 page background under the title bar
export const CHEVRON = id(1876);         // 8x13 row arrow
export const MUSIC_MENU = [              // 29x29 row icons (normal state; the next ID is the highlighted one)
  ["Genius Mixes", id(3072)], ["Playlists", id(3076)], ["Artists", id(3082)], ["Albums", id(3080)],
  ["Songs", id(3084)], ["Genres", id(3088)], ["Composers", id(3090)],
];

// Now Playing
export const NO_ARTWORK = id(1878);      // 128x128 placeholder when a song has no art
export const NP_LINE = id(3187);         // 240x1 rule under the track header
export const NP_PANEL = id(3228);        // 240x125 control panel at the bottom
export const NP_PREV = id(3190);
export const NP_NEXT = id(3191);
export const NP_PLAY = id(3192);
export const NP_PAUSE = id(3193);
export const VOL_KNOB = id(3110);        // 23x23 round knob


// How each image is treated by the theme colour (from the project's 2026-11 hand-themed build).
const KEEP = [[2213, 2213], [3393, 3393], [3421, 3421], [3416, 3420], [3042, 3042], [3425, 3425], [3450, 3475],
  // Grouped-list cards (Settings etc.): 1966 is a white rounded frame around rows the firmware's code fills
  // with fixed white, so a tinted frame looks two-tone on the device. Keep the card family stock.
  [1959, 1966]];
const SCENE = [[2215, 2226], [2228, 2239], [2241, 2252], [2254, 2265], [2267, 2278], [2280, 2291],
  [2293, 2304], [2306, 2317], [2908, 2918], [2920, 2930], [2932, 2943], [2945, 2956], [2958, 2969],
  [2971, 2982], [2984, 2994], [2996, 3006], [3008, 3018], [3020, 3030], [3032, 3032]];
const SOLID = [[2329, 2735], [2737, 2819], [2845, 2903]];
const MUTE = [[1883, 1905]];
const WARN = [[2025, 2026], [2030, 2031], [2043, 2045], [2098, 2098], [2105, 2105], [3293, 3293],
  [3301, 3302], [3578, 3579]];
const inRanges = (n, ranges) => ranges.some(([a, b]) => n >= a && n <= b);

export function classify(imageId) {
  const n = imageId - BASE;
  if (ICONS.some((i) => i.id === imageId) || imageId === TAP_MASK || inRanges(n, KEEP)) return "keep";
  if (inRanges(n, SCENE)) return "scene";
  if (inRanges(n, SOLID)) return "solid";
  if (inRanges(n, MUTE)) return "mute";
  if (inRanges(n, WARN)) return "warn";
  return "ui";
}
