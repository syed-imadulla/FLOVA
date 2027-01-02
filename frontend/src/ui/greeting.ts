// =====================================================================
// Flova | Greeting on Home
// A time-of-day greeting that suits everyone, whatever their religion or region
// ("Good morning, Syed"), instead of one community's word such as "Namaste".
// =====================================================================

export function timeGreeting(now: Date = new Date()): string {
  const h = now.getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  return "Good evening";
}

export function homeGreeting(firstName: string, now: Date = new Date()): string {
  const g = timeGreeting(now);
  return firstName ? `${g}, ${firstName}` : g;
}
