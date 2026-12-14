import test from "node:test";
import assert from "node:assert/strict";
import { FILM_POST_URL, publicFilmPost } from "../app/data/film-post.ts";

test("an unpublished invitation has no link, and a configured link must lead to a public Zhihu post", () => {
  if (FILM_POST_URL) assert.ok(publicFilmPost(FILM_POST_URL), "Check the film invitation URL");
  for (const candidate of [
    "", "  ", "not a URL", "https://www.zhihu.com/", "http://zhuanlan.zhihu.com/p/123",
    "https://zhuanlan.zhihu.com/p/123/edit", "https://zhuanlan.zhihu.com.e.invalid/p/123",
    "https://reader@www.zhihu.com/pin/123", "https://www.zhihu.com/people/123",
  ]) assert.equal(publicFilmPost(candidate), null);
});

test("invitation links keep the post ID intact and discard share tracking", () => {
  for (const url of [
    "https://zhuanlan.zhihu.com/p/12345678901234567890",
    "https://www.zhihu.com/question/123/answer/234", "https://www.zhihu.com/pin/345",
  ]) assert.equal(publicFilmPost(" " + url + "/?utm_source=share#comment "), url);
});
