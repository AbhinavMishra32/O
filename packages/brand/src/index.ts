// The product name lives here and only here. "O" is a code name.
export const brand = {
  name: "O",
  slug: "o",
  cliName: "o",
  dataDirName: ".o",
  dockerImage: "o-computer",
} as const

export type Brand = typeof brand
