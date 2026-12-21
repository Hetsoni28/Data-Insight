/** The example dataset behind the landing page. Every number shown is worked out from these rows. */
export const MONTHS = [
  { month: "Jan", revenue: 142000, customers: 480, margin: 76.4 },
  { month: "Feb", revenue: 158000, customers: 512, margin: 77.1 },
  { month: "Mar", revenue: 174000, customers: 554, margin: 78.0 },
  { month: "Apr", revenue: 191000, customers: 602, margin: 78.5 },
  { month: "May", revenue: 215000, customers: 668, margin: 79.2 },
  { month: "Jun", revenue: 238000, customers: 720, margin: 80.1 },
  { month: "Jul", revenue: 192000, customers: 640, margin: 74.5 },
  { month: "Aug", revenue: 265000, customers: 810, margin: 81.3 },
  { month: "Sep", revenue: 294000, customers: 890, margin: 82.0 },
  { month: "Oct", revenue: 328000, customers: 975, margin: 82.8 },
  { month: "Nov", revenue: 365000, customers: 1060, margin: 83.5 },
  { month: "Dec", revenue: 412000, customers: 1180, margin: 84.2 },
]

export const number = (n: number) => n.toLocaleString("en-US")
export const dollars = (n: number) => `$${number(n)}`
