import {
  Bike,
  BookOpen,
  Camera,
  Coffee,
  CookingPot,
  Dumbbell,
  Flower2,
  Footprints,
  Gamepad2,
  Gem,
  Gift,
  Headphones,
  Lamp,
  Laptop,
  Music,
  Palette,
  PawPrint,
  Plane,
  Puzzle,
  Shirt,
  Smartphone,
  Tent,
  Ticket,
  Watch,
} from "lucide-static";
import { m } from "./i18n/m";

/** The icons a wish can have (lucide, ISC). The database checks the keys: `list_items_icon_check`. */
export const WISH_ICONS = {
  gift: { label: () => m.icon_gift(), svg: Gift },
  book: { label: () => m.icon_book(), svg: BookOpen },
  headphones: { label: () => m.icon_headphones(), svg: Headphones },
  music: { label: () => m.icon_music(), svg: Music },
  game: { label: () => m.icon_game(), svg: Gamepad2 },
  puzzle: { label: () => m.icon_puzzle(), svg: Puzzle },
  art: { label: () => m.icon_art(), svg: Palette },
  camera: { label: () => m.icon_camera(), svg: Camera },
  computer: { label: () => m.icon_computer(), svg: Laptop },
  phone: { label: () => m.icon_phone(), svg: Smartphone },
  watch: { label: () => m.icon_watch(), svg: Watch },
  jewellery: { label: () => m.icon_jewellery(), svg: Gem },
  clothes: { label: () => m.icon_clothes(), svg: Shirt },
  shoes: { label: () => m.icon_shoes(), svg: Footprints },
  bike: { label: () => m.icon_bike(), svg: Bike },
  sport: { label: () => m.icon_sport(), svg: Dumbbell },
  outdoor: { label: () => m.icon_outdoor(), svg: Tent },
  travel: { label: () => m.icon_travel(), svg: Plane },
  ticket: { label: () => m.icon_ticket(), svg: Ticket },
  kitchen: { label: () => m.icon_kitchen(), svg: CookingPot },
  drink: { label: () => m.icon_drink(), svg: Coffee },
  home: { label: () => m.icon_home(), svg: Lamp },
  garden: { label: () => m.icon_garden(), svg: Flower2 },
  pet: { label: () => m.icon_pet(), svg: PawPrint },
} as const;

export type WishIconKey = keyof typeof WISH_ICONS;
export const WISH_ICON_KEYS = Object.keys(WISH_ICONS) as WishIconKey[];

/** The stored value: `null` stands for the gift, and for anything that is not an icon. */
export const cleanIcon = (value: unknown): WishIconKey | null =>
  typeof value === "string" && value !== "gift" && Object.hasOwn(WISH_ICONS, value) ? (value as WishIconKey) : null;
