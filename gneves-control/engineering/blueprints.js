const blueprints = (() => {
  const repeat = (n, make) => Array.from({length:n}, (_,i) => make(i)).join('');
  const n = v => +v.toFixed(2);
  const svg = body => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 102" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
  const path = (d, attrs='') => '<path d="'+d+'" '+attrs+'/>';
  const ink = (opacity, weight=1.4) => 'fill="currentColor" fill-opacity="'+opacity+'" stroke-width="'+weight+'"';
  const oval = (x,y,rx,ry,attrs='') => '<ellipse cx="'+n(x)+'" cy="'+n(y)+'" rx="'+rx+'" ry="'+ry+'" '+attrs+'/>';
  const pos = (x,y,body,extra='') => '<g transform="translate('+x+' '+y+') '+extra+'">'+body+'</g>';
  const clip = (id,p,body,inverse=true) => '<defs><clipPath id="gn-proof-'+id+'"><path clip-rule="evenodd" d="'+(inverse?'M-200 -200H220V220H-200Z ':'')+p+'"/></clipPath></defs><g clip-path="url(#gn-proof-'+id+')">'+body+'</g>';
  const ellipse = (x,y,rx,ry) => 'M'+(x-rx)+' '+y+'a'+rx+' '+ry+' 0 1 1 '+(2*rx)+' 0a'+rx+' '+ry+' 0 1 1 '+(-2*rx)+' 0Z';

  // Enrolador. A projeção do eixo é horizontal no sistema local.
  const rim = x => ellipse(x,0,24,35);
  const flange = x => pos(x,0,
    path('M0 -35H4A24 35 0 0 1 4 35H0',ink(.14,1.7)) +
    oval(0,0,24,35,ink(.07,1.85)) +
    oval(0,0,20.6,30.7,'stroke-width="1"') +
    repeat(6,i=>{
      const a=i*Math.PI/3;
      return oval(15*Math.cos(a),22*Math.sin(a),1.6,2.3,ink(.25,1.15));
    }) +
    oval(0,0,9.6,14.1,ink(.09)) +
    oval(0,0,5.7,8.4,'stroke-width="1.9"') +
    path('M2 -7.8C-2 -4.6 -2 4.6 2 7.8M22 -14l4 0M24 0h4M22 14h4','stroke-width="1"')
  );
  const cable = path('M4 -28.8H44A20 28.8 0 0 1 44 28.8H4Z',ink(.11,1.6)) +
    repeat(10,i=>path('M'+(5+3.85*i)+' -28.8a20 28.8 0 0 1 0 57.6','stroke-width="1.15"')) +
    path('M25 -5L63 -5M24 8L62 8','opacity=".36" stroke-width=".9"');
  const reel = svg(pos(35,61,
    clip('rim',rim(4),
      clip('cable','M-28 -29H44A20 29 0 0 1 44 29H-28Z',flange(45)) + cable
    ) + flange(0),
    'rotate(-24)') +
    path('M69 76C82 70 84 90 97 86C104 84 106 75 115 77M67 79C81 73 82 94 98 89C106 87 107 78 115 80', 'stroke-width="1.8"') +
    path('M115 77q2 1 0 3'));

  // Poste, ferragens, cruzeta e três isoladores de pino.
  const pin = (x,y) => pos(x,y,
    path('M-1.6 0v-5m3.2 5v-5M-3 -14v-5l3 -1.2 3 1.2v5',ink(.19)) +
    repeat(3,i=>pos(0,-5-3.9*i,path('M-6 .2Q-6 -1 -3.2 -3.2H3.2Q6 -1 6 .2Q0 3.7 -6 .2Z',ink(.17,1.35)))) +
    path('M-2 -17h4','stroke-width="1"')
  );
  const pole = svg(
    path('M4 32Q15 23 21 18L44 5M23 44L56 25L86 6M51 57L92 33L116 17','opacity=".85" stroke-width="1.6"') +
    path('M49 92L51.5 36L60 38L65 35L68 91L61 96Z',ink(.09,1.65)) +
    path('M60 38L61 96L68 91L65 35Z',ink(.18,1.3)) +
    path('M51.5 36L56.5 33.3L65 35L60 38Z',ink(.2)) +
    path('M53 88L54 65L57.5 66L57.7 89Z',ink(.06,1.05)) +
    repeat(4,i=>oval(64,71+5*i,.85,1.6,ink(.2,1))) +
    path('M21 43L54 69L57 67L26 42ZM64 66L92 55L98 56L65.5 69Z',ink(.17)) +
    path('M10 38L95 56V62L10 44Z',ink(.15,1.75)) +
    path('M10 38L20 34L105 52L95 56Z',ink(.08,1.5)) +
    path('M95 56L105 52V58L95 62Z',ink(.27)) +
    path('M48 46v6l12 3v-6ZM50 52v6l10 2 6 -3v-4M50 63L61 66L66 63','stroke-width="1.15"') +
    [17,34,54,79,90].map(x=>oval(x,41+(x-10)*.212,1.1,1.25,ink(.32,1))).join('') +
    pin(21,37) + pin(56,44) + pin(92,52) +
    path('M4 32L21 18L33 11M26 43L56 25L67 18M70 46L92 33L108 23','stroke-width="1.8"')
  );

  // Cuba, aletas, tampa, terminais e buchas de alta tensão.
  const bushing = (x,y,s=1) => pos(x,y,
    oval(0,0,7.2,2.8,ink(.15)) +
    path('M-3.7 0V-4M3.7 0V-4M-2.4 -12V-18H2.4V-12M0 -18V-22',ink(.14)) +
    repeat(3,i=>pos(0,-4-3.5*i,path('M-6 0L-3 -3H3L6 0Q0 3.5 -6 0Z',ink(.22,1.35)))) +
    path('M-2 -21H2'), 'scale('+s+')');
  const transformer = svg(
    path('M20 34V79A39 14 0 0 0 98 79V34',ink(.075,1.8)) +
    path('M20 74A39 14 0 0 0 98 74M20 78A39 14 0 0 0 98 78','stroke-width="1.25"') +
    path('M17 33V37A42 14 0 0 0 101 37V33',ink(.2)) +
    oval(59,33,42,14,ink(.06,1.8)) +
    path('M23 33A36 10 0 0 0 95 33M30 29L30 23Q31 19 34 22V26M89 27V21Q92 20 93 24V30','stroke-width="1.2"') +
    bushing(58,25,.92) + bushing(40,32) + bushing(78,33) +
    repeat(4,i=>pos(23+4.2*i,48+2.3*i,
      path('M0 0L-8 3V31L0 27Z',ink(.18,1.15))+path('M-6 5V27','stroke-width=".9"'))) +
    repeat(4,i=>pos(89+3.4*i,54-2.2*i,
      path('M0 0L7 3V31L0 27Z',ink(.16,1.2))+path('M5 5V26','stroke-width=".9"'))) +
    repeat(3,i=>pos(46+i*13,56+(i===1?1.1:0),
      oval(0,0,4.6,5.2,ink(.14,1.25))+
      path('M-2 -1V5Q0 7 2 5V-1Z',ink(.15,1.35))+oval(0,-1,2,1.4,ink(.35,1)))) +
    path('M44 67Q59 69.5 73 67V82Q59 84.5 44 82Z',ink(.12,1.35)) +
    path('M48 71Q59 72.6 69 71M48 75Q59 76.6 69 75M48 79L60 80M80 64V79','stroke-width="1.1"')
  );

  // Dentado em projeção oblíqua com faces laterais e contra-furo.
  const point = (r,a) => {
    const x=r*Math.cos(a),y=.72*r*Math.sin(a);
    return [n(57+x*.93969+y*.34202),n(44-x*.34202+y*.93969)];
  };
  const ring = (r,x=57,y=44,style='') => oval(x,y,r,n(.72*r),'transform="rotate(-20 '+x+' '+y+')" '+style);
  const shift = p => [n(p[0]+5),n(p[1]+13)];
  const points = [];
  for(let i=0;i<10;i++){
    for(const [r,a] of [[39,-18],[39,-11],[50,-7],[50,7],[39,11]]) points.push(point(r,(i*36+a)*Math.PI/180));
  }
  const outer='M'+points.join('L')+'Z';
  const bore='M'+Array.from({length:64},(_,i)=>point(15,Math.PI*i/32)).join('L')+'Z';
  const faces=points.map((a,i)=>{
    const b=points[(i+1)%points.length];
    if((b[1]-a[1])*5<=(b[0]-a[0])*13) return '';
    return path('M'+[a,b,shift(b),shift(a)].join('L')+'Z',ink(i%5===2?.22:.1,1.45));
  }).join('');
  const gear = svg(
    clip('teeth',outer,faces) +
    path(outer+bore,ink(.08,1.9)+' fill-rule="evenodd"') +
    ring(32,57,44,'stroke-width="1.2"') + ring(20,57,44,'stroke-width="1.25"') +
    repeat(5,i=>{
      const [x,y]=point(26,i*Math.PI*.4-.4);
      return ring(3.3,x,y,ink(.18,1.2));
    }) +
    clip('shaft',bore,path(bore+('M'+Array.from({length:64},(_,i)=>shift(point(15,Math.PI*i/32))).join('L')+'Z'),ink(.21,1.5)+' fill-rule="evenodd"')+
      path('M45 40l5 13M51 35l4 11M64 33l4 11','opacity=".6" stroke-width="1"'),false)
  );
  return [reel,pole,transformer,gear];
})();
