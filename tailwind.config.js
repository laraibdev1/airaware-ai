const c = (n) => `hsl(var(--${n}) / <alpha-value>)`;
module.exports = {
  content: ["./app/**/*.tsx", "./components/**/*.tsx"],
  theme: { extend: {
    colors: { background: c("background"), foreground: c("foreground"), card: c("card"), border: c("border"),
      muted: c("muted"), "muted-foreground": c("muted-foreground"), primary: c("primary"), "primary-foreground": c("primary-foreground"), ring: c("ring") },
    borderRadius: { lg: "0.75rem", md: "0.5rem" },
  } },
};