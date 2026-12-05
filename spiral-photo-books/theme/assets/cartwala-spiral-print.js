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

  function pdf(pages, width, height) {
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
    const w = width * 72, h = height * 72;
    const kids = pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ');
    append('%PDF-1.7\n');
    object(1, `<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None /Duplex /DuplexFlip${width > height ? 'Short' : 'Long'}Edge >> >>`);
    object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>`);
    pages.forEach((image, index) => {
      const id = 3 + index * 3;
      const paint = `q\n${w} 0 0 ${h} 0 0 cm\n/Img Do\nQ\n`;
      object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Img ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`);
      object(id + 1, `<< /Type /XObject /Subtype /Image /Width ${width * 300} /Height ${height * 300} /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode /Length ${image.size} >>\nstream\n`, image, '\nendstream');
      object(id + 2, `<< /Length ${bytes(paint).length} >>\nstream\n${paint}endstream`);
    });
    const xref = length;
    append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    offsets.slice(1).forEach((offset) => append(`${String(offset).padStart(10, '0')} 00000 n \n`));
    append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, {type: 'application/pdf'});
  }

  window.CartwalaSpiralPrint = {jpeg300, pdf};
})();
