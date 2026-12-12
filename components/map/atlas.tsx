import "./atlas.css";

export const routes = [
  ["雾海灯塔", "海岛 · 寻迹", "每隔七年，雾海里会多出一座岛。今早，失踪的灯塔守夜人寄来一张海图，标出的终点正是你的家。"],
  ["赤砂王庭", "沙漠 · 权谋", "王都被沙暴掩埋，三支商队各带来一位自称王储的孩子。你须在下一次日食前，护送真正的继承人穿越盐湖。"],
  ["雪境来信", "雪山 · 悬疑", "大雪封山的第七天，观测站收到了明天的求救信号。发信人是你，坐标指向一座已消失的冰川旅馆。"],
  ["星港末班车", "未来 · 科幻", "地球的最后一班星际列车停在了废弃的太空港。乘客都在沉睡，车窗外一座城市正重复着同一分钟。"],
  ["风栖古道", "山林 · 志怪", "山神离去之后，村里人开始忘记彼此的名字。你沿着会移动的石阶上山，为每一户人家找回失去的记忆。"],
  ["月下钟楼", "奇幻 · 解谜", "群鸦守护的城堡每晚会少一间房。午夜钟响之前，你要带着一把不会开锁的钥匙，找到被抹去的藏书室。"],
] as const;

const colors = [
  ["#d9eeee","#ffad73","#a6d0cb","#528e97","#225363"],
  ["#ffe4bf","#e98249","#ecb476","#c7784b","#824139"],
  ["#e2edf9","#fff","#b0c8e2","#7599be","#36567b"],
  ["#f6dce2","#ff947e","#cfabc6","#876b98","#483f68"],
  ["#eef0d5","#ffbc6e","#bed4ad","#79a389","#285c53"],
  ["#dddff6","#fff8da","#b1abd6","#817cae","#433e6d"],
];

export function Vista({ index = 0 }: { index?: number }) {
  const [sky,sun,far,mid,ink] = colors[index];
  return <svg aria-hidden="true" viewBox="0 0 320 160" preserveAspectRatio="xMidYMid slice" className="vista">
    <path fill={sky} d="M0 0h320v160H0z"/>
    <circle fill={sun} cx="218" cy="51" r="29"/>
    <path fill="#fff" opacity=".63" d="M8 40h116l-28-4q-12-22-29-5-11-6-24 5zm215 18h98l-21-4q-14-18-32-4-9-2-14 4z"/>
    <path fill={far} d={index===1?"M0 91Q83 28 180 87T320 69V160H0Z":"M0 75L36 57 62 66 123 24 186 74 210 65 242 81 292 35 320 55V160H0Z"}/>
    {index!==1 && <path fill="white" opacity=".82" d="M85 50l38-26 37 29-29-15 6 10-17-11-13 12 3-9zm183 7 24-22 23 16-23-8-8 10 1-7z"/>}
    <path fill={mid} d="M0 67Q70 74 142 104L197 96Q238 97 320 69V136H0Z"/>
    <g fill={ink}>
      {index===0 && <g transform="translate(242 35)"><path d="M0 65l5-39h10l5 39zm1-40v-3h18v3zm2-12 7-7 7 7v10H3z"/><path fill="#fff6ce" d="M6 15h8v6H6zm-1 14h10l1 9H4zm-2 18h14l1 9H2z"/></g>}
      {index===1 && <path d="M42 100l48-53 48 53zm73 0 27-33 33 33zM231 100v-36h5v-8h4v8h5v36z"/>}
      {index===3 && Array.from({length:20},(_,i)=><path key={i} transform={`translate(${i*16} ${70+21*Math.sin(i*8)})`} d="M0 50V0h3v-8h2v8h6v12h4v45z"/>)}
      {index===5 && <path d="M55 100V60l9-17 8 17v9h10V38l9-25 9 25v19h18V46l7-18 8 18v26h9v-8l8-15 8 15v39z"/>}
      <path d="M0 83Q58 83 134 106L200 106Q270 83 320 88V160H0Z"/>
    </g>
    <path fill={sky} d="M0 107H320L212 121H140L196 126 256 160H0Z"/>
    <path fill="white" opacity=".86" d="M178 109h60l-44 2h30l-17 2zm-99 5h50l-27 2zm43 13 78 2-40 3z"/>
    <path fill={mid} d="M0 115Q66 115 167 160H0zm320-1-131 20 20 26h111z"/>
    <path fill={ink} d="M0 118L152 160H0zm320-6-141 48h141z"/>
    {(index===2||index===4||index===0)&&[10,23,41,57,68,91,248,264,287,303,312].map(x=><path key={x} fill={ink} transform={`translate(${x} ${124+Math.min(x,320-x)*.3}) scale(${.4+Math.abs(Math.cos(x))*.87})`} d="M0-50l-8 22h4l-9 17h6L-16 2h32L7-11h6L4-28h4zM-2 0h4v10h-4z"/>)}
    <path fill="none" stroke={ink} strokeWidth="1.6" strokeLinecap="round" d="M148 18q6 0 9 5 3-6 9-6m4 13q5 0 7 4 2-5 7-5m-51-18q3 0 5 3 2-4 5-4"/>
  </svg>;
}
