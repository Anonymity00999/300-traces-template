// 知乎活动帖发布后，在引号内粘贴公开链接。留空时，首页和指令库都会隐藏入口。
export const FILM_POST_URL = "";

export function publicFilmPost(value: string): string | null {
  if (!value.trim()) return null;
  try {
    const { origin, pathname, username, password } = new URL(value);
    if (username || password) return null;
    const path = pathname.replace(/\/$/, "");
    const article = origin === "https://zhuanlan.zhihu.com" && /^\/p\/\d+$/.test(path);
    const post = origin === "https://www.zhihu.com" &&
      /^\/(?:pin\/\d+|question\/\d+\/answer\/\d+)$/.test(path);
    return article || post ? origin + path : null;
  } catch {
    return null;
  }
}
