import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }
export function shortDate(value?: string | null) { if (!value) return "No activity yet"; const date = new Date(value); return Number.isNaN(date.getTime()) ? "Unknown date" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date); }
export function timeAgo(value?: string | null) { if (!value) return "No activity yet"; const date = new Date(value); if (Number.isNaN(date.getTime())) return "Unknown date"; const days = Math.floor((Date.now() - date.getTime()) / 86_400_000); if (days < 1) return "Today"; if (days === 1) return "Yesterday"; if (days < 30) return `${days} days ago`; if (days < 365) return `${Math.floor(days / 30)} months ago`; return `${Math.floor(days / 365)} years ago`; }
