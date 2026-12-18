import {
  Store, Car, Home, User, Crown, Star, Gift, Gem, Shirt, Shield, Zap, KeyRound, Briefcase, Plane, Bike, Sparkles, Gamepad2, Heart, Skull, Smartphone,
  type LucideIcon,
} from 'lucide-react';

/** Icon for each name in CATEGORY_ICONS (lib/storeCategories.ts) */
export const CATEGORY_ICON: Record<string, LucideIcon> = {
  store: Store, car: Car, home: Home, user: User, crown: Crown, star: Star, gift: Gift, gem: Gem, shirt: Shirt, shield: Shield,
  zap: Zap, key: KeyRound, briefcase: Briefcase, plane: Plane, bike: Bike, sparkles: Sparkles, gamepad: Gamepad2, heart: Heart, skull: Skull, phone: Smartphone,
};
export const categoryIcon = (name?: string) => CATEGORY_ICON[name ?? ''] ?? Store;
