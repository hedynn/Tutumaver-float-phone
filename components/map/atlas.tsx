import { memo, useId } from "react";
import { Anchor, Sun, MountainSnow, Orbit, Trees, Castle, Compass } from "lucide-react";
import "./atlas.css";

export const routes = [
  ["雾海灯塔", "海岛 · 寻迹", "每隔七年，雾海里会多出一座岛。今早，失踪的灯塔守夜人寄来一张海图，标出的终点正是你的家。"],
  ["赤砂王庭", "沙漠 · 权谋", "王都被沙暴掩埋，三支商队各带来一位自称王储的孩子。你须在下一次日食前，护送真正的继承人穿越盐湖。"],
  ["雪境来信", "雪山 · 悬疑", "大雪封山的第七天，观测站收到了明天的求救信号。发信人是你，坐标指向一座已消失的冰川旅馆。"],
  ["星港末班车", "未来 · 科幻", "地球的最后一班星际列车停在了废弃的太空港。乘客都在沉睡，车窗外一座城市正重复着同一分钟。"],
  ["风栖古道", "山林 · 志怪", "山神离去之后，村里人开始忘记彼此的名字。你沿着会移动的石阶上山，为每一户人家找回失去的记忆。"],
  ["月下钟楼", "奇幻 · 解谜", "群鸦守护的城堡每晚会少一间房。午夜钟响之前，你要带着一把不会开锁的钥匙，找到被抹去的藏书室。"],
] as const;

const plates = [
  ["白礁湾","鲸落岛","FOG BAY", Anchor, "#99c4c3","#4a8584","#b64529"],
  ["日落关","流金城","RED SANDS", Sun, "#e6b675","#b17742","#9f341c"],
  ["霜岭","北境驿站","NORTH PASS", MountainSnow, "#b4cddd","#60829c","#32567a"],
  ["星环港","零号站","ORBITAL", Orbit, "#c5b6cc","#837394","#73305a"],
  ["松风谷","隐山寺","OLD TRAIL", Trees, "#adbf96","#6b8250","#a93920"],
  ["暮鸦镇","银月堡","MOON KEEP", Castle, "#abb5c6","#586981","#433e69"],
  ["南风渡","云岫岭","WORLD ATLAS", Compass, "#a2c7bb","#527c70","#b74025"],
] as const;

// Closed, nested survey lines. Build once per plate, including its coastal shelf.
function relief(seed: number) {
  return Array.from({length: 19}, (_, i) => {
    const r = 1 - i * .052;
    const points = Array.from({length: 96}, (_, j) => {
      const a = j * Math.PI / 48;
      const d = r * (1 + .16*Math.sin(3*a+seed) + .11*Math.cos(5*a-seed)
        + .06*Math.sin(9*a+seed) + .035*Math.cos(17*a) + .012*Math.sin(19*a+seed));
      return [Math.round(106*d*Math.cos(a)+12*r*r), Math.round(81*d*Math.sin(a))];
    });
    return "M"+points.map(([x,y])=>x+","+y).join("L")+"Z";
  });
}
const terrain = plates.map((_,i) => relief(i+1));

export const Vista = memo(function Vista({ index, compact=false }: { index?: number; compact?:boolean }) {
  const id = useId().replace(/:/g,"");
  const hero = index === undefined;
  const n = index ?? 6;
  const [port,peak,post,Mark,water,ink,seal] = plates[n];
  const paper = "#f9efd7";
  const x = hero ? 224 : n%2 ? 81 : 237;
  const y = hero ? 102 : n%2 ? 109 : 70;
  const landscape = (k:number,transform:string) => (
    <g transform={transform} stroke={ink} strokeLinejoin="round">
      {terrain[k].map((d,i)=><path key={i} d={d}
        fill={i===2 ? paper : i%5===0 && i>2 ? ink : "none"}
        fillOpacity={i===2 ? 1 : .085} strokeWidth={i===2 ? 2 : i%5===2 ? 1.3 : .82}
        strokeOpacity={i===2 ? .95 : .59}/>)}
    </g>
  );
  return <svg aria-hidden="true" viewBox={compact?"45 0 210 176":"0 0 300 176"} preserveAspectRatio="xMidYMid slice" className="vista">
    <defs>
      <pattern id={id+"grid"} width="43" height="43" patternUnits="userSpaceOnUse" patternTransform="rotate(-9)">
        <path d="M0 43V0H43" stroke="#4e5c4b" strokeOpacity=".35" strokeWidth="1" fill="none"/>
        <path d="M18 21h6m-3-3v6" stroke="#59513a" opacity=".34"/>
      </pattern>
      <pattern id={id+"sea"} width="24" height="7" patternUnits="userSpaceOnUse">
        <path d="M0 3q6-3 12 0t12 0" stroke={paper} strokeOpacity=".45" fill="none"/>
      </pattern>
      <path id={id+"curve"} d="M-30 0a30 30 0 0 1 60 0"/>
    </defs>
    <rect width="300" height="176" fill={water}/>
    <rect width="300" height="176" fill={`url(#${id}sea)`}/>
    {landscape(n,`translate(${n%2?271:34} ${n%3*46+30}) rotate(${n*64}) scale(1.66 1.42)`)}
    {landscape((n+3)%7,`translate(${n%2?45:248} ${n%2?8:170}) rotate(${n*38}) scale(1.18 .96)`)}
    {landscape((n+1)%7,`translate(${n%2?124:171} ${n%2?97:63}) scale(.24 .18)`)}
    <rect width="300" height="176" fill={`url(#${id}grid)`}/>
    <g transform={n%2?"translate(300 176) rotate(180)":undefined}>
      <path d="M-5 149Q54 150 81 110C125 45 119 26 171 63S228 134 315 102" stroke="#a53a21" fill="none" strokeWidth="2.4" strokeDasharray="6 5"/>
      {[ [81,110],[171,63] ].map(([a,b])=><circle key={a} cx={a} cy={b} r="5" fill={paper} stroke="#a53a21" strokeWidth="3"/>)}
    </g>
    {!compact && <g fontFamily="Songti SC,serif" fontWeight="bold" fill="#343729" stroke={paper} strokeWidth="4" paintOrder="stroke" textAnchor="middle">
      {!hero && <text x={n%2?219:79} y={n%2?51:98} fontSize="20" letterSpacing="3">{port}</text>}
      <text x={hero ? 182 : n%2?149:157} y={n%2?141:47} fontSize="16" letterSpacing="2">{peak}</text>
    </g>}
    <g transform={`translate(${compact?150:x} ${compact?88:y}) rotate(${n%2?14:-16}) scale(${compact?1.36:hero ? .87 : 1})`} color={seal} opacity=".94">
      <circle r="44" stroke={seal} strokeWidth="3" fill={paper} fillOpacity=".89"/>
      <circle r="39" stroke={seal} strokeDasharray="1.6 2.2" strokeWidth="2" fill="none"/>
      <path d="M-35 14h70M-35 18h70" fill="none" stroke={seal} strokeWidth="1.6"/>
      <Mark x={-15} y={-17} size={30} strokeWidth={1.8}/>
      <g fontFamily="monospace" fontWeight="bold" textAnchor="middle" fill={seal}>
        <text fontSize="11" letterSpacing="1"><textPath href={`#${id}curve`} startOffset="50%">{post}</textPath></text>
        <text y="30" fontSize="12" letterSpacing="1">N° 0{n+1}</text>
      </g>
      {[0,6,12].map(d=><path key={d} transform={`translate(0 ${d-6}) scale(${n%2?-1:1} 1)`} d="M44 0q10-7 20 0t20 0t20 0" fill="none" stroke={seal} strokeWidth="2"/>)}
    </g>
  </svg>;
});
