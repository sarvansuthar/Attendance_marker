import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: "#1d3329",
        forest: "#286449",
        sage: "#eaf2ec",
      },
    },
  },
  plugins: [],
};

export default config;
