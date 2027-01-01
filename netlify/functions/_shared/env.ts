export const getEnv = (name: string) => Netlify.env.get(name) || "";
