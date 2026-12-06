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

  function themedPaper(ctx, width, height, design, enabled, decorations, insideCover, mirrored) {
    ctx.fillStyle = '#fbfaf8';
    ctx.fillRect(0, 0, width, height);
    if (!enabled) return;
    const unit = Math.min(width,height);
    ctx.fillStyle = design.paper;
    ctx.globalAlpha = insideCover ? .82 : .60;
    ctx.fillRect(0,0,width,height);
    if (!decorations) { ctx.globalAlpha = 1; return; }
    ctx.save();
    ctx.translate(mirrored ? width : 0,0);
    if (mirrored) ctx.scale(-1,1);
    ctx.globalAlpha = insideCover ? .12 : .075;
    ctx.strokeStyle = design.ink;
    ctx.lineWidth = unit * .003;
    ctx.strokeRect(width*.057,height*.053,width*.886,height*.894);
    for (let i=0; i<18; i++) {
      const x = i%2 ? .105+(i*37%81)/100 : .10+(i*31%81)/100;
      const y = i%2 ? .84+(i*13%10)/100 : .065+(i*17%10)/100;
      motif(ctx,design.motif,width*x,height*y,unit*(.012+i%4*.003),design.ink,i+design.layout);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function draw(canvas, width, height, book, index) {
    const {design, photos, text} = book;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', {alpha: false});
    const unit = Math.min(width, height);
    if (index === 'front-inside' || index === 'back-inside') {
      themedPaper(ctx,width,height,design,book.background!==false,book.decorations!==false,true,index==='front-inside');
      return;
    }
    const {start,cw,front,back,collage,areas} = geometry(width,height,book,index);
    const ch=height, layout=design.layout;
    if (front || back) {
      ctx.fillStyle = book.background === false ? '#fbfaf8' : design.paper;
      ctx.fillRect(0,0,width,height);
    } else {
      themedPaper(ctx,width,height,design,book.background!==false,book.decorations!==false,false,index%2===0);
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
