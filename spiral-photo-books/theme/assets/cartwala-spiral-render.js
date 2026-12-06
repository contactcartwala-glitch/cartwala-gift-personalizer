(() => {
  const layouts = [
    [.05,.07,.90,.66], [.06,.08,.88,.65], [.07,.06,.86,.67], [.04,.065,.92,.665], [.08,.065,.84,.665],
    [.055,.075,.89,.655], [.065,.07,.87,.66], [.04,.055,.92,.675], [.06,.105,.88,.625], [.07,.08,.86,.65]
  ];
  const photoLayouts = [
    [.08,.09,.84,.82], [.15,.13,.70,.70], [.12,.16,.76,.68], [.09,.17,.82,.69], [.19,.08,.62,.80],
    [.14,.09,.72,.72], [.13,.16,.74,.68], [.07,.10,.86,.81], [.09,.25,.82,.61], [.18,.15,.64,.68]
  ];

  function motif(ctx, kind, x, y, r, color, variant) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(variant * .26);
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = r * .10;
    ctx.beginPath();
    if (kind === 'heart') {
      ctx.moveTo(0, r * .8);
      ctx.bezierCurveTo(-r * 2, -r * .4, -r * .58, -r * 1.3, 0, -r * .50);
      ctx.bezierCurveTo(r * .58, -r * 1.3, r * 2, -r * .4, 0, r * .8);
      ctx.fill();
    } else if (kind === 'floral') {
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        ctx.moveTo(r * Math.cos(a), r * Math.sin(a));
        ctx.ellipse(.56 * r * Math.cos(a), .56 * r * Math.sin(a), .45 * r, .20 * r, a, 0, Math.PI * 2);
      }
      ctx.stroke();
    } else if (kind === 'confetti') {
      ctx.fillRect(-r / 4, -r, r / 2, r * 2);
      ctx.fillRect(-r, -r / 4, r * 2, r / 2);
    } else {
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, rr = i % 2 ? r * .29 : r;
        ctx.lineTo(rr * Math.cos(a), rr * Math.sin(a));
      }
      ctx.closePath();
      ctx.fill();
      if (kind === 'compass') { ctx.beginPath(); ctx.arc(0, 0, r * 1.2, 0, 2 * Math.PI); ctx.stroke(); }
    }
    ctx.restore();
  }

  function fitText(ctx, text, x, y, maxWidth, size, face, color) {
    if (!text) return;
    ctx.font = `600 ${size}px ${face}`;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (ctx.measureText(text).width > maxWidth) {
      ctx.font = `600 ${Math.max(size * .48, size * maxWidth / ctx.measureText(text).width)}px ${face}`;
    }
    ctx.fillText(text, x, y, maxWidth);
  }

  function placement(photo, w, h) {
    const {image, zoom = 1, rotation = 0, panX = 0, panY = 0, focusY = .5} = photo;
    const iw = image.naturalWidth || image.width;
    const ih = image.naturalHeight || image.height;
    const turned = rotation % 180 !== 0;
    const rw = turned ? ih : iw, rh = turned ? iw : ih;
    const scale = Math.min(w / rw, h / rh) * zoom;
    const roomX = Math.max(0, rw * scale - w);
    const roomY = Math.max(0, rh * scale - h);
    const offsetY = Math.max(-roomY / 2, Math.min(roomY / 2, roomY * panY / 200 + (.5-focusY)*rh*scale));
    return {iw, ih, scale, roomX, roomY, x:w/2+roomX*panX/200, y:h/2+offsetY};
  }

  function drawPhoto(ctx, photo, box, treatment, design, seed) {
    const [x, y, w, h] = box;
    const {image, rotation = 0, brightness = 100, contrast = 100, saturation = 100} = photo || {};
    ctx.save();
    ctx.beginPath();
    if (treatment === 4 && !image) {
      ctx.moveTo(x, y + h);
      ctx.lineTo(x, y + h * .22);
      ctx.quadraticCurveTo(x + w / 2, y - h * .22, x + w, y + h * .22);
      ctx.lineTo(x + w, y + h);
      ctx.closePath();
    } else {
      ctx.roundRect(x, y, w, h, image ? 0 : Math.min(w,h) * (treatment === 9 ? .12 : .015));
    }
    ctx.clip();
    if (image) {
      const {iw,ih,scale,x:cx,y:cy} = placement(photo,w,h);
      if (brightness!==100 || contrast!==100 || saturation!==100) {
        ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
      }
      ctx.translate(x+cx,y+cy);
      ctx.rotate(rotation * Math.PI / 180);
      ctx.drawImage(image, -iw * scale / 2, -ih * scale / 2, iw * scale, ih * scale);
    } else {
      ctx.fillStyle = design.ink;
      ctx.globalAlpha = .10;
      ctx.fillRect(x,y,w,h);
      ctx.globalAlpha = .31;
      for (let i = 0; i < 11; i++) {
        motif(ctx, design.motif, x + w * ((i * 37 + 16 + seed * 7) % 100) / 100,
          y + h * ((i * 69 + 19 + seed * 11) % 100) / 100, Math.min(w,h) * (.035 + (i % 4) * .022), design.ink, i);
      }
    }
    ctx.restore();
  }

  function geometry(width, height, book, index) {
    const unit = Math.min(width,height);
    const front = index === 0, back = index === book.pages+1;
    const binding = unit * .30 / Math.min(...(book.dimensions || [4,6]));
    const start = back || (!front && index%2===0) ? 0 : binding;
    const cw = width-binding;
    const slots = book.assignments?.[index] || [];
    const collage = !front && !back && slots.length > 1;
    if (!collage) {
      const layout = book.design.layout;
      const normalized = front || back ? layouts[layout] : photoLayouts[layout];
      const image = book.photos?.[slots[0]]?.image;
      const wide = image && (image.naturalWidth || image.width) > (image.naturalHeight || image.height) * 1.2;
      const coverRatio = wide ? 1.5 : 1.24;
      const photoHeight = .652 + [0,.012,-.006,.004,.009][layout%5];
      const photoWidth = Math.min(.90,height * photoHeight * coverRatio / cw);
      const coverLayout = width > height && (front || back)
        ? [(1-photoWidth)/2, .064, photoWidth, photoHeight]
        : normalized;
      const [x,y,w,h] = coverLayout.map((value,i)=>value*(i%2 ? height : cw));
      return {start,cw,front,back,collage,areas:[{row:slots[0],x:x+start,y,w,h}]};
    }
    const columns = slots.length > 4 && width > height ? 3 : slots.length === 2 && width <= height ? 1 : 2;
    const rows = Math.ceil(slots.length/columns);
    const inset = unit*.067, gap = unit*.034;
    const w = (cw-2*inset-gap*(columns-1))/columns;
    const h = (height-2.65*inset-gap*(rows-1))/rows;
    const areas = slots.map((row,i)=>{
      const line = Math.floor(i/columns);
      const cells = Math.min(columns,slots.length-line*columns);
      const x = start+inset+(columns-cells)*(w+gap)/2+(i%columns)*(w+gap);
      return {row,x,y:inset+line*(h+gap),w,h};
    });
    return {start,cw,front,back,collage,areas};
  }

  function drawCrop(canvas, photo, width, height) {
    canvas.width=width;
    canvas.height=height;
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#fbfaf8';
    ctx.fillRect(0,0,width,height);
    drawPhoto(ctx,photo,[0,0,width,height],0,null,0);
  }

  // Illustrations use the same 100-unit canvas in the editor and print artwork.
  const symbols = {
    cake: [
      [0,'M16 79H84L78 87H22Z M27 52H73Q79 52 79 58V78H21V58Q21 52 27 52Z'],
      [1,'M21 59Q28 48 36 59T51 59T65 59T79 59V67Q72 76 65 67T51 67T36 67T21 67Z M33 31H39V53H33Z M47 27H53V53H47Z M61 31H67V53H61Z'],
      [2,'M36 27C28 26 32 18 37 12C42 21 43 25 36 27Z M50 23C42 22 46 13 51 7C56 17 57 21 50 23Z M64 27C56 26 60 18 65 12C70 21 71 25 64 27Z']
    ],
    balloons: [
      [0,'M31 63C7 60 8 22 30 21C53 22 55 59 31 63Z M31 63L26 72H37Z'],
      [1,'M70 52C45 48 46 10 68 9C94 7 95 47 70 52Z M70 52L65 60H76Z'],
      [2,'M28 70Q16 83 37 96 M71 59Q82 72 56 97',true]
    ],
    envelope: [
      [0,'M12 35Q12 29 18 29H82Q88 29 88 35V76Q88 82 82 82H18Q12 82 12 76Z'],
      [1,'M15 34L50 59L85 34 M14 77L38 54 M86 77L62 54',true],
      [2,'M50 54C32 44 33 31 41 31Q47 31 50 37Q54 30 60 32C70 36 66 45 50 54Z']
    ],
    hearts: [
      [0,'M38 78C2 57 3 26 22 24Q33 23 40 36Q50 20 62 26C83 39 72 58 38 78Z'],
      [1,'M68 62C46 49 47 28 59 27Q67 27 71 35Q78 24 86 28C101 36 94 50 68 62Z'],
      [2,'M16 16L23 10 M81 76L87 82 M52 15L54 7',true]
    ],
    rings: [
      [0,'M51 59A19 19 0 1 1 13 59A19 19 0 1 1 51 59Z M82 61A19 19 0 1 1 44 61A19 19 0 1 1 82 61Z',true],
      [1,'M21 35L26 25H38L43 35L32 45Z M56 36L61 26H73L78 36L67 46Z'],
      [2,'M17 22L11 15 M49 22L47 12 M83 22L92 15',true]
    ],
    bouquet: [
      [0,'M45 82Q67 58 71 20 M45 82Q40 54 23 26 M45 82Q52 56 48 25',true],
      [1,'M43 76Q25 54 20 61Q24 75 43 76Z M49 73Q73 50 82 57Q76 72 49 73Z M48 54Q58 39 65 41Q63 54 48 54Z'],
      [2,'M33 29A12 12 0 1 1 9 29A12 12 0 1 1 33 29Z M60 22A12 12 0 1 1 36 22A12 12 0 1 1 60 22Z M83 24A12 12 0 1 1 59 24A12 12 0 1 1 83 24Z']
    ],
    moon: [
      [0,'M64 16C33 10 14 35 21 59C28 84 59 91 80 70C47 77 32 43 64 16Z'],
      [1,'M70 22L73 30L81 33L73 36L70 44L67 36L59 33L67 30Z M85 47L87 53L93 55L87 57L85 63L83 57L77 55L83 53Z M30 9L32 14L38 16L32 18L30 24L28 18L22 16L28 14Z'],
      [2,'M18 86Q19 76 30 77Q36 66 47 76Q61 74 63 86Z']
    ],
    cradle: [
      [0,'M17 48H83Q80 76 50 77Q20 76 17 48Z'],
      [1,'M18 84Q50 97 82 84 M36 75L31 87 M64 75L69 87',true],
      [2,'M18 44Q22 11 51 15V45Z M63 20L66 27L73 30L66 33L63 40L60 33L53 30L60 27Z']
    ],
    glasses: [
      [0,'M19 19H44L42 34Q42 49 31 52Q19 48 19 34Z M56 19H81V34Q81 48 69 52Q57 49 56 34Z M31 52V78 M69 52V78 M22 79H40 M60 79H78',true],
      [1,'M22 32H41Q39 46 31 48Q24 45 22 32Z M59 32H78Q76 46 69 48Q61 45 59 32Z'],
      [2,'M50 10V19 M45 14H55 M12 49L8 55 M87 49L92 55',true]
    ],
    wreath: [
      [0,'M27 81Q6 73 15 44Q19 32 31 24 M73 81Q94 73 85 44Q81 32 69 24',true],
      [1,'M24 74Q6 70 8 58Q20 61 24 74Z M17 54Q7 40 17 31Q22 40 17 54Z M22 44Q22 28 36 23Q35 39 22 44Z M76 74Q94 70 92 58Q80 61 76 74Z M83 54Q93 40 83 31Q78 40 83 54Z M78 44Q78 28 64 23Q65 39 78 44Z'],
      [2,'M50 71C31 58 34 45 43 45Q48 45 50 51Q54 44 60 46C69 50 64 63 50 71Z']
    ],
    home: [
      [0,'M22 44L50 21L78 44V80H22Z'],
      [1,'M11 44L50 12L89 44 M60 21V14H71V30',true],
      [2,'M43 54H57V80H43Z M29 55H38V65H29Z M62 55H71V65H62Z']
    ],
    tree: [
      [0,'M47 84L49 48L30 36L32 31L50 42L66 32L69 37L55 49L57 84Z'],
      [1,'M27 57C4 54 10 30 24 28C20 12 43 7 50 19C59 5 80 14 78 30C95 33 95 55 76 57Z'],
      [2,'M50 34C40 28 40 21 45 21Q48 21 50 24Q54 19 58 22C62 25 57 31 50 34Z']
    ],
    snapshots: [
      [0,'M13 16L58 9L66 65L21 72Z M36 30L82 26L87 83L41 89Z'],
      [1,'M43 37L76 34L80 65L47 69Z M20 23L53 18L54 27L23 33Z'],
      [2,'M61 62C46 54 49 44 55 45Q61 45 63 49Q69 42 74 46C82 53 72 60 61 62Z']
    ],
    bracelet: [
      [0,'M89 51A39 27 0 1 1 11 51A39 27 0 1 1 89 51Z',true],
      [1,'M18 56A8 8 0 1 1 2 56A8 8 0 1 1 18 56Z M33 70A8 8 0 1 1 17 70A8 8 0 1 1 33 70Z M85 70A8 8 0 1 1 69 70A8 8 0 1 1 85 70Z M98 55A8 8 0 1 1 82 55A8 8 0 1 1 98 55Z'],
      [2,'M50 89L44 78L33 77L41 69L39 58L50 63L61 58L59 69L67 77L56 78Z']
    ],
    plane: [
      [0,'M7 43L91 13L68 85L51 62L40 78L39 58Z'],
      [1,'M39 58L79 24L51 62',true],
      [2,'M10 75Q6 83 22 91Q39 99 51 86',true]
    ],
    compassRose: [
      [0,'M82 50A32 32 0 1 1 18 50A32 32 0 1 1 82 50Z',true],
      [1,'M63 30L57 58L36 70L43 42Z'],
      [2,'M36 70L43 42L57 58Z M46 8H54V17H46Z M46 83H54V92H46Z']
    ]
  };
  for (const layers of Object.values(symbols)) {
    for (const layer of layers) layer[1] = new Path2D(layer[1]);
  }
  const interiors = {
    Birthday: ['cake','balloons','#de756f','#d9a43b','Happy Birthday','Make a wish'],
    Love: ['hearts','envelope','#d66789','#dca5a0','Our love story','With love'],
    Wedding: ['rings','bouquet','#8d9c77','#ca9b51','Our wedding','Together, always'],
    'Baby & Barasala': ['cradle','moon','#75a5b5','#daa375','A little blessing','Sweet dreams'],
    Anniversary: ['glasses','wreath','#a1829c','#c5974d','Happy Anniversary','More memories together'],
    Family: ['tree','home','#82a17a','#c28e63','Our family','Home is with you'],
    Friendship: ['snapshots','bracelet','#a284be','#da957d','Better together','To more good times'],
    Travel: ['plane','compassRose','#73a6ac','#d3a36a','Our adventures','Until the next trip']
  };

  function birthdayBunting(ctx,width,height,colors) {
    ctx.save();
    ctx.translate(width*.045,height*.034);
    ctx.scale(width*.91,height*.19);
    ctx.globalAlpha = .44;
    ctx.strokeStyle = colors[0];
    ctx.lineWidth = .006;
    ctx.stroke(new Path2D('M0 0 Q.5 .62 1 0'));
    for (let i=0;i<10;i++) {
      const x = .05+i*.10;
      const y = 1.24*x*(1-x);
      ctx.fillStyle = colors[i%3];
      ctx.beginPath();
      ctx.moveTo(x-.024,y-.025);
      ctx.lineTo(x+.024,y+.018);
      ctx.lineTo(x,y+.23);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawSymbol(ctx, symbol, x, y, size, palette, opacity, rotation=0) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(rotation);
    ctx.scale(size/100,size/100);
    ctx.translate(-50,-50);
    ctx.globalAlpha = opacity;
    ctx.lineWidth = 3;
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const [ink,path,stroke] of symbols[symbol]) {
      ctx.fillStyle = ctx.strokeStyle = palette[ink];
      if (stroke) ctx.stroke(path);
      else ctx.fill(path);
    }
    ctx.restore();
  }

  function themedPaper(ctx, width, height, book, index) {
    const {design, background, decorations, text} = book;
    const [hero,accent,first,second,opening,closing] = interiors[design.occasion] || interiors.Family;
    const panel = typeof index === 'string';
    const isBack = index === 'back-inside';
    const isEmpty = !panel && !book.assignments?.[index]?.length;
    const fullArt = panel || isEmpty;
    const unit = Math.min(width,height);
    const bind = unit*.30/Math.min(...(book.dimensions || [4,6]));
    const rightBound = index === 'front-inside' || (!panel && index%2===0);
    const origin = rightBound ? 0 : bind;
    const areaW = width-bind;
    ctx.fillStyle = '#fbfaf8';
    ctx.fillRect(0,0,width,height);
    if (background === false) return;
    ctx.fillStyle = design.paper;
    ctx.globalAlpha = .85;
    ctx.fillRect(0,0,width,height);
    ctx.globalAlpha = 1;
    if (decorations === false) return;
    ctx.save();
    ctx.translate(origin,0);
    const colors = [design.ink,first,second];
    for (const [x,y,r,color] of [[.1,.14,.27,first],[.91,.87,.33,second]]) {
      ctx.globalAlpha = .16;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(areaW*x,height*y,unit*r,0,Math.PI*2);
      ctx.fill();
    }
    ctx.globalAlpha = .30;
    ctx.strokeStyle = first;
    ctx.lineWidth = unit*.004;
    ctx.strokeRect(areaW*.035,height*.034,areaW*.93,height*.932);
    for (let i=0;i<12;i++) {
      const x = (i*17+design.layout*7)%86/100+.075;
      const y = (i%2 ? .925 : .07)+(i%3-1)*.016;
      ctx.globalAlpha = .40;
      motif(ctx,design.motif,areaW*x,height*y,unit*(.009+i%3*.005),colors[i%3],i);
    }
    if (design.occasion === 'Birthday') birthdayBunting(ctx,areaW,height,colors);
    if (fullArt) {
      const alternate = isBack || (isEmpty && index%2===0);
      drawSymbol(ctx,alternate ? accent : hero,areaW*.5,height*.43,unit*.44,colors,.83);
      drawSymbol(ctx,alternate ? hero : accent,areaW*.145,height*.21,unit*.16,colors,.53,-.14);
      drawSymbol(ctx,alternate ? hero : accent,areaW*.85,height*.77,unit*.16,colors,.53,.14);
      ctx.globalAlpha = .95;
      fitText(ctx,panel ? (isBack ? closing : opening) : design.occasion,areaW*.5,height*.70,areaW*.70,unit*.065,design.font,design.ink);
      if (panel && !isBack) {
        fitText(ctx,text?.name || design.title,areaW*.5,height*.80,areaW*.70,unit*.036,'sans-serif',design.ink);
      }
    } else {
      const swap = (index + design.layout)%2===0;
      drawSymbol(ctx,swap ? hero : accent,areaW*.077,height*.082,unit*.126,colors,.53,-.13);
      drawSymbol(ctx,swap ? accent : hero,areaW*.922,height*.912,unit*.128,colors,.54,.12);
      drawSymbol(ctx,swap ? hero : accent,areaW*.5,height*.5,unit*.25,colors,.14,.08);
    }
    ctx.restore();
  }

  function draw(canvas, width, height, book, index) {
    const {design, photos, text} = book;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', {alpha: false});
    const unit = Math.min(width, height);
    if (index === 'front-inside' || index === 'back-inside') {
      themedPaper(ctx,width,height,book,index);
      return;
    }
    const {start,cw,front,back,collage,areas} = geometry(width,height,book,index);
    const ch=height, layout=design.layout;
    if (front || back) {
      ctx.fillStyle = book.background === false ? '#fbfaf8' : design.paper;
      ctx.fillRect(0,0,width,height);
    } else {
      themedPaper(ctx,width,height,book,index);
    }
    ctx.translate(start, 0);
    ctx.strokeStyle = design.ink;
    ctx.lineWidth = unit * .004;
    ctx.globalAlpha = front || back ? .5 : .18;
    if (book.decorations !== false && [0, 2, 6, 9].includes(layout)) ctx.strokeRect(cw*.04, ch*.034, cw*.92, ch*.932);
    if (book.decorations !== false && layout === 6) ctx.strokeRect(cw*.055, ch*.047, cw*.89, ch*.906);
    if (book.background !== false && [1, 3, 8].includes(layout)) {
      ctx.fillStyle = design.ink;
      ctx.globalAlpha = front || back ? .12 : .045;
      ctx.fillRect(0, ch*(layout === 8 ? .05 : .72), cw, ch*.15);
    }
    ctx.globalAlpha = .25;
    for (let i = 0; i < (book.decorations !== false && (front || back) ? 5 : 0); i++) {
      motif(ctx, design.motif, cw * ((i * 37 + 6) % 90 + 6) / 100,
        ch * (i % 2 ? .092 : .91), unit * (.018 + (i % 3) * .006), design.ink, i + layout);
    }
    ctx.globalAlpha = 1;
    for (const [i,area] of areas.entries()) {
      const {x,y,w,h,row}=area;
      if (!collage && book.decorations !== false && (layout===5 || layout===6)) {
        ctx.fillStyle='#fff9f0';
        ctx.fillRect(x-start-unit*.016,y-unit*.016,w+unit*.032,h+unit*.032);
      }
      if (row !== undefined || front || back) {
        drawPhoto(ctx,photos?.[row],[x-start,y,w,h],collage ? 0 : layout,design,index+i);
      }
    }
    if (front) {
      ctx.save();
      ctx.translate(cw/2,ch*.78);
      ctx.rotate((book.titleRotation || 0) * Math.PI / 180);
      fitText(ctx, text?.name || design.title, 0, 0, cw*.82, unit*.081 * (book.titleSize || 100)/100, design.font, design.ink);
      ctx.restore();
      fitText(ctx, text?.date || design.occasion, cw/2, ch*.865, cw*.80, unit*.037, 'sans-serif', design.ink);
    } else if (back) {
      const message = text?.message || 'Made to remember';
      const words = message.trim().split(/\s+/);
      let line = '';
      const lines = [];
      for (const word of words) {
        if (line && (line + ' ' + word).length > 32) { lines.push(line); line = ''; }
        line += (line ? ' ' : '') + word;
      }
      if (line) lines.push(line);
      lines.slice(0, 4).forEach((value, i) => fitText(ctx, value, cw/2, ch * (.74 + .052*i), cw*.77, unit*.046, design.font, design.ink));
    } else {
      fitText(ctx, String(index), cw/2, ch*.943, cw*.14, unit*.032, 'sans-serif', design.ink);
    }
  }

  function arrange(count, pages, perPage = 2) {
    const book = Array.from({length: pages + 2}, () => []);
    if (!count) return book;
    book[0].push(0);
    if (count > 1) book[pages + 1].push(count - 1);
    const inner = Math.max(0, count - 2);
    for (let i = 0; i < inner; i++) book[1 + Math.floor(i / perPage)].push(i+1);
    return book;
  }

  window.CartwalaSpiralRender = {draw, arrange, drawCrop, geometry, placement};
})();
