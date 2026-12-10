import {describe,expect,it} from "vitest";
import {classifyClip,safeEmbedUrl} from "@/lib/media";
describe("accepted media links",()=>{
  it.each([
    ["https://youtu.be/Example_9x","https://www.youtube-nocookie.com/embed/Example_9x"],
    ["https://www.youtube.com/shorts/Example_9x","https://www.youtube-nocookie.com/embed/Example_9x"],
    ["https://vimeo.com/98765/abcdef","https://player.vimeo.com/video/98765?h=abcdef"],
  ])("normalizes %s",(raw,url)=>expect(safeEmbedUrl(raw)).toBe(url));
  it("only embeds supported hosts and rejects non-HTTPS and credentials",()=>{
    expect(classifyClip("https://example.net/video")?.kind).toBe("link");
    expect(classifyClip("https://example.net/video.mp4")?.kind).toBe("video");
    expect(classifyClip("http://example.net/video.mp4")).toBeNull();
    expect(classifyClip("https://x:y@example.net/video")).toBeNull();
  });
});
