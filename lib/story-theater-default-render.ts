// Keep the persisted built-in HTML byte-identical. Historical template
// snapshots and the width detector rely on exact identity, so the smaller
// paragraph gap is a display-only adaptation for this known stock template.
export const STORY_DEFAULT_THEATER_RENDER = `<style>
:root{--text:#3e3934}
@media(prefers-color-scheme:dark){:root{--text:#e7e1d8}}
*{box-sizing:border-box}body{margin:0;background:transparent;color:var(--text);font:13px/1.8 Georgia,"Songti SC",serif}
.theater{padding:2px 0;white-space:pre-wrap;overflow-wrap:anywhere}
</style>
<div id="text" class="theater"></div>
<script>document.getElementById('text').textContent=window.STORY_RAW||''</script>`;

export function prepareStoryTheaterDisplayHtml(html: string): string {
  if (html !== STORY_DEFAULT_THEATER_RENDER) return html;
  return html
    .replace("</style>", ".theater>p{margin:0;font:inherit}.theater>p+p{margin-top:.7em}\n</style>")
    .replace(
      "<script>document.getElementById('text').textContent=window.STORY_RAW||''</script>",
      String.raw`<script>(function(){
  var root=document.getElementById('text'),raw=window.STORY_RAW||'';
  var paragraphs=raw.replace(/\r\n?/g,'\n').split(/\n[ \t]*\n(?:[ \t]*\n)*/);
  paragraphs.forEach(function(text){var p=document.createElement('p');p.textContent=text;root.appendChild(p)});
})();</script>`
    );
}
