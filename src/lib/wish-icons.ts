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

/** The icons a wish can have (lucide, ISC). The database checks the keys: `list_items_icon_check`. */
export const WISH_ICONS = {
  gift: { label: "Gift", svg: Gift },
  book: { label: "Book", svg: BookOpen },
  headphones: { label: "Headphones", svg: Headphones },
  music: { label: "Music", svg: Music },
  game: { label: "Video game", svg: Gamepad2 },
  puzzle: { label: "Toy or puzzle", svg: Puzzle },
  art: { label: "Art", svg: Palette },
  camera: { label: "Camera", svg: Camera },
  computer: { label: "Computer", svg: Laptop },
  phone: { label: "Phone", svg: Smartphone },
  watch: { label: "Watch", svg: Watch },
  jewellery: { label: "Jewellery", svg: Gem },
  clothes: { label: "Clothes", svg: Shirt },
  shoes: { label: "Shoes", svg: Footprints },
  bike: { label: "Bike", svg: Bike },
  sport: { label: "Sport", svg: Dumbbell },
  outdoor: { label: "Outdoors", svg: Tent },
  travel: { label: "Travel", svg: Plane },
  ticket: { label: "Ticket", svg: Ticket },
  kitchen: { label: "Kitchen", svg: CookingPot },
  drink: { label: "Coffee or tea", svg: Coffee },
  home: { label: "Home", svg: Lamp },
  garden: { label: "Garden", svg: Flower2 },
  pet: { label: "Pet", svg: PawPrint },
} as const;

export type WishIconKey = keyof typeof WISH_ICONS;
export const WISH_ICON_KEYS = Object.keys(WISH_ICONS) as WishIconKey[];

/** The stored value: `null` stands for the gift, and for anything that is not an icon. */
export const cleanIcon = (value: unknown): WishIconKey | null =>
  typeof value === "string" && value !== "gift" && Object.hasOwn(WISH_ICONS, value) ? (value as WishIconKey) : null;
