(() => {
  const encoder = new TextEncoder();
  const bytes = (text) => encoder.encode(text);
  function jpeg300(canvas, quality = .93) {
    return new Promise((resolve, reject) => canvas.toBlob(async (blob) => {
      if (!blob) return reject(new Error('A page could not be rendered.'));
      try {
        const data = new Uint8Array(await blob.arrayBuffer());
        if (data[2] === 255 && data[3] === 224 && String.fromCharCode(...data.subarray(6, 11)) === 'JFIF\0') {
          data.set([1, 1, 44, 1, 44], 13);
          return resolve(new Blob([data], {type: 'image/jpeg'}));
        }
        const jfif = new Uint8Array([255,224,0,16,74,70,73,70,0,1,1,1,1,44,1,44,0,0]);
        resolve(new Blob([data.subarray(0, 2), jfif, data.subarray(2)], {type: 'image/jpeg'}));
      } catch (error) { reject(error); }
    }, 'image/jpeg', quality));
  }

  function writePDF(sides, width, height, imageWidth, imageHeight) {
    const parts = [];
    const offsets = [0];
    let length = 0;
    function append(value) {
      const part = typeof value === 'string' ? bytes(value) : value;
      parts.push(part);
      length += part.size ?? part.byteLength;
    }
    function object(id, ...contents) {
      offsets[id] = length;
      append(`${id} 0 obj\n`);
      contents.forEach(append);
      append('\nendobj\n');
    }
    const w = width*72, h = height*72;
    let nextId = 4;
    const pageIds = sides.map(({cells}) => {
      const ids = {page:nextId++, content:nextId++, images:cells.map(()=>nextId++)};
      return ids;
    });
    append('%PDF-1.7\n');
    object(1, `<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None /Duplex /DuplexFlip${width > height ? 'Short' : 'Long'}Edge >> >>`);
    object(2, `<< /Type /Pages /Count ${sides.length} /Kids [${pageIds.map(ids=>ids.page+' 0 R').join(' ')}] >>`);
    object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    const pt = n => (n*72).toFixed(4);
    sides.forEach(({cells,label},page)=>{
      const ids = pageIds[page];
      const resources = ids.images.map((id,i)=>`/Img${i || ''} ${id} 0 R`).join(' ');
      object(ids.page,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << ${resources} >> /Font << /F1 3 0 R >> >> /Contents ${ids.content} 0 R >>`);
      let paint = label ? `0 G 0.35 w BT /F1 8 Tf 18 ${h-16} Td (${label}) Tj ET\n` : '';
      for (const [index,cell] of cells.entries()) {
        const {image,x,y,rotation,cut} = cell;
        const slotW = rotation ? imageHeight : imageWidth, slotH = rotation ? imageWidth : imageHeight;
        const matrix = rotation === 90 ? [0,imageWidth,-imageHeight,0,x+slotW,y]
          : rotation === -90 ? [0,-imageWidth,imageHeight,0,x,y+slotH]
          : [imageWidth,0,0,imageHeight,x,y];
        paint += `q ${matrix.map(pt).join(' ')} cm /Img${index || ''} Do Q\n`;
        if (cut) {
          const line = (x1,y1,x2,y2) => `${pt(x1)} ${pt(y1)} m ${pt(x2)} ${pt(y2)} l\n`;
          for (const [cx,dirX] of [[x,-1],[x+slotW,1]]) {
            for (const [cy,dirY] of [[y,-1],[y+slotH,1]]) {
              paint += line(cx+dirX*.025,cy,cx+dirX*.085,cy);
              paint += line(cx,cy+dirY*.025,cx,cy+dirY*.085);
            }
          }
          paint += `S BT /F1 5 Tf ${pt(x+.022)} ${pt(y-.075)} Td (${cut}) Tj ET\n`;
        }
        object(ids.images[index],`<< /Type /XObject /Subtype /Image /Width ${imageWidth*300} /Height ${imageHeight*300} /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode /Length ${image.size} >>\nstream\n`,image,'\nendstream');
      }
      object(ids.content,`<< /Length ${bytes(paint).length} >>\nstream\n${paint}endstream`);
    });
    const xref = length;
    append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    offsets.slice(1).forEach((offset) => append(`${String(offset).padStart(10, '0')} 00000 n \n`));
    append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, {type: 'application/pdf'});
  }

  function pdf(pages,width,height) {
    return writePDF(pages.map(image=>({cells:[{image,x:0,y:0,rotation:0}]})),width,height,width,height);
  }

  function sheetLayout(width,height) {
    const gap = .20, marginX = .25, marginY = .30;
    const packing = (w,h,rotation) => {
      const columns = Math.floor((13-2*marginX+gap)/(w+gap)+1e-9);
      const rows = Math.floor((19-2*marginY+gap)/(h+gap)+1e-9);
      return {w,h,rotation,columns,rows,capacity:columns*rows};
    };
    const upright = packing(width,height,0);
    const turned = packing(height,width,90);
    const {w,h,rotation,columns,rows,capacity} = turned.capacity > upright.capacity ? turned : upright;
    if (!capacity) throw new Error('This trim size cannot fit a 13 × 19 sheet.');
    const left = (13-columns*w-(columns-1)*gap)/2;
    const top = (19+rows*h+(rows-1)*gap)/2;
    const slots = Array.from({length:capacity},(_,slot)=>({
      x:left+(slot%columns)*(w+gap), y:top-h-Math.floor(slot/columns)*(h+gap)
    }));
    return {slots,w,rotation};
  }

  function imposedPDF(artwork, pages, width, height) {
    const {slots,w,rotation} = sheetLayout(width,height);
    const sides = [];
    function impose(pairs,stock,prefix) {
      const sheets = Math.ceil(pairs.length/slots.length);
      for (let sheet=0;sheet<sheets;sheet++) {
        for (const side of [0,1]) {
          const cells = slots.flatMap(({x,y},slot)=>{
            const index = slot*sheets+sheet;
            if (index>=pairs.length) return [];
            const image = artwork.get(pairs[index][side]);
            if (!image) throw new Error('A required print side is missing.');
            return [{image,x:side ? 13-x-w : x,y,rotation:side ? -rotation : rotation,cut:`${prefix}${index+1}`}];
          });
          sides.push({cells,label:`${stock} | Sheet ${sheet+1}/${sheets} | ${side ? 'BACK' : 'FRONT'} | 100% / LONG EDGE`});
        }
      }
    }
    impose([[0,'front-inside'],['back-inside',pages+1]],'COVER STOCK','C');
    impose(Array.from({length:pages/2},(_,i)=>[2*i+1,2*i+2]),'INNER STOCK','P');
    return writePDF(sides,13,19,width,height);
  }

  const crcTable = Uint32Array.from({length:256},(_,value)=>{
    for (let bit=0;bit<8;bit++) value = value & 1 ? (value >>> 1)^0xedb88320 : value >>> 1;
    return value;
  });

  async function zipFiles(files,onFile) {
    const parts = [], directory = [];
    let offset = 0, directoryLength = 0;
    for (const [i,{name,blob}] of files.entries()) {
      const filename = bytes(name);
      let crc = 0xffffffff;
      for await (const chunk of blob.stream()) {
        for (const byte of chunk) crc = (crc >>> 8)^crcTable[(crc^byte)&255];
      }
      crc = (crc^0xffffffff) >>> 0;
      const local = new Uint8Array(30), entry = new Uint8Array(46);
      const l = new DataView(local.buffer), d = new DataView(entry.buffer);
      l.setUint32(0,0x04034b50,true);
      l.setUint16(4,20,true);
      l.setUint16(6,0x0800,true);
      l.setUint16(12,0x21,true);
      l.setUint32(14,crc,true);
      l.setUint32(18,blob.size,true);
      l.setUint32(22,blob.size,true);
      l.setUint16(26,filename.length,true);
      d.setUint32(0,0x02014b50,true);
      d.setUint16(4,20,true);
      entry.set(local.subarray(4,30),6);
      d.setUint32(42,offset,true);
      parts.push(local,filename,blob);
      directory.push(entry,filename);
      offset += local.length+filename.length+blob.size;
      directoryLength += entry.length+filename.length;
      onFile?.(i+1);
    }
    const end = new Uint8Array(22), e = new DataView(end.buffer);
    e.setUint32(0,0x06054b50,true);
    e.setUint16(8,files.length,true);
    e.setUint16(10,files.length,true);
    e.setUint32(12,directoryLength,true);
    e.setUint32(16,offset,true);
    return new Blob([...parts,...directory,end],{type:'application/zip'});
  }

  window.CartwalaSpiralPrint = {jpeg300,pdf,imposedPDF,zipFiles};
})();
