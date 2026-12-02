const paths={
 send:'M22 2 2 10l7 3 3 7 10-18ZM9 13 22 2',
 bot:'M12 3v3m-2-3h4M5 10H3v7h2m14-7h2v7h-2M5 8h14v12H5zM9 12v2m6-2v2m-5 3h4',
 users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.9M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m7-8a4 4 0 0 1 0 8',
 zap:'M13 2 3 14h8l-1 8 11-12h-8l1-8Z',
 trophy:'M8 3h8v6a4 4 0 0 1-8 0V3ZM8 5H3v3a4 4 0 0 0 5 4m8-7h5v3a4 4 0 0 1-5 4M12 13v5m-5 3h10m-9 0v-3h8v3',
 box:'m12 3 9 5-9 5-9-5 9-5ZM3 8v9l9 5 9-5V8m-9 5v9',
 bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0',
 news:'M4 10v4h4l10 5V5l-10 5H4Zm4 4 2 6m11-10v4',
 chat:'M21 11a8 8 0 0 1-8 8H5l-3 3v-8a8 8 0 0 1 8-8h3a8 8 0 0 1 8 5Z',
 qr:'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h3v3h3v3h-6m6-6h0M12 3v3m0 6h3m-12 0h3m6 6v3',
 external:'M7 17 17 7M7 7h10v10',x:'m6 6 12 12M18 6 6 18',arrow:'M4 12h16m-6-6 6 6-6 6',
 chart:'M3 3v18h18M7 16v-5m5 5V7m5 9V4',
 eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
 link:'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2'
}
export function telegramIcon(doc,kind){
 const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg')
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24','aria-hidden':'true',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round'}))svg.setAttribute(k,v)
 const p=doc.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',paths[kind]??paths.send);svg.append(p);return svg
}
