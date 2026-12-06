"""Verify duplex imposition and private order archive packaging."""
from io import BytesIO
import itertools
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from uuid import UUID
from zipfile import ZipFile

from PIL import Image
from pypdf import PdfReader

root = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'fulfilment'))
from collect_orders import package_order

script = r'''
global.window = {};
require(process.argv[1]);
const fs = require("node:fs");
const [width,height,count] = process.argv.slice(2).map(Number);
const order = [0,"front-inside",...Array.from({length:count},(_,i)=>i+1),"back-inside",count+1];
const artwork = new Map(order.map((key,i)=>[key,new Blob([Buffer.from("logical-side-"+i)])]));
window.CartwalaSpiralPrint.imposedPDF(artwork,count,width,height).arrayBuffer()
  .then(buffer=>process.stdout.write(Buffer.from(buffer)));
'''
tool = root/'theme/assets/cartwala-spiral-print.js'
matrix = re.compile(rb'q ([\d. -]+) cm /Img\d* Do Q')


def inspect(pdf, count):
    reader = PdfReader(BytesIO(pdf))
    expected = {f'P{i}': (2*i, 2*i+1) for i in range(1,count//2+1)}
    expected.update({'C1': (0,1),'C2':(count+2,count+3)})
    seen = []
    assert reader.trailer['/Root']['/ViewerPreferences']['/Duplex'] == '/DuplexFlipLongEdge'
    for front, back in itertools.batched(reader.pages,2):
        assert tuple(front.mediabox)==tuple(back.mediabox)==(0,0,936,1368)
        assert 'FRONT' in front.extract_text() and 'BACK' in back.extract_text()
        front_ids=re.findall(r'\b[CP]\d+\b',front.extract_text())
        back_ids=re.findall(r'\b[CP]\d+\b',back.extract_text())
        assert front_ids==back_ids
        front_cells=matrix.findall(front.get_contents().get_data())
        back_cells=matrix.findall(back.get_contents().get_data())
        assert len(front_cells)==len(back_cells)==len(front_ids)
        for i,(cut, f, b) in enumerate(zip(front_ids,front_cells,back_cells,strict=True)):
            a,m,n,d,x,y = map(float,f.split())
            ba,bm,bn,bd,bx,by = map(float,b.split())
            assert (ba,bm,bn,bd)==(a,-m,-n,d)
            if n:  # Opposite 90° rotations carry the gutter around the same cut edge.
                assert abs(x+bx-936)<.01 and abs(by-y-m)<.01
                assert 0<x+n<x<936 and 0<y<y+m<1368
            else:
                assert abs(x+bx+a-936)<.01 and y==by
                assert 0<x<x+a<936 and 0<y<y+d<1368
            image = '/Img' + (str(i) if i else '')
            for page, logical in zip((front,back),expected[cut],strict=True):
                raw = page['/Resources']['/XObject'][image].get_object().get_data()
                assert raw==f'logical-side-{logical}'.encode()
            seen.append(cut)
    assert sorted(seen)==sorted(expected)


for (short,long), count, landscape in itertools.product(((4,6),(6,9),(8,12)),(10,20,30,40),(False,True)):
    width,height=(long,short) if landscape else (short,long)
    pdf=subprocess.check_output(['node','-e',script,str(tool),str(width),str(height),str(count)])
    inspect(pdf,count)

book = str(UUID(int=1))
photo = BytesIO()
Image.new('RGB',(2,3),'orange').save(photo,'JPEG')
original=photo.getvalue()
files={
    'book.json':json.dumps({'id':book,'originalNames':['collage.jpg','collage.jpg'],'originalTypes':['image/jpeg']*2}).encode(),
    'print.pdf':pdf,'original-000.jpg':original,'original-001.jpg':original
}
with tempfile.TemporaryDirectory() as directory:
    open_file=lambda ref,name: BytesIO(files[name]) if ref==book else None
    output=package_order(Path(directory),'4001','#1004',[book],open_file)
    assert package_order(Path(directory),'4001','#1004',[book],None)==output
    assert len(list(output.iterdir()))==2
    with ZipFile(output/'1004-print.zip') as archive:
        assert archive.testzip() is None and archive.read('book-01/13x19-duplex.pdf')==pdf
    with ZipFile(output/'1004-original-photos.zip') as archive:
        assert sorted(archive.namelist())==['book-01/001-collage.jpg','book-01/002-collage.jpg']
        assert all(archive.read(name)==original for name in archive.namelist())

browser_zip = r"""
global.window={};
require(process.argv[1]);
window.CartwalaSpiralPrint.zipFiles([{name:"001-తెలుగు.jpg",blob:new Blob(["original bytes"])}])
  .then(x=>x.arrayBuffer()).then(x=>process.stdout.write(Buffer.from(x)));
"""
with ZipFile(BytesIO(subprocess.check_output(['node','-e',browser_zip,str(tool)]))) as archive:
    assert archive.testzip() is None
    assert archive.read('001-తెలుగు.jpg')==b'original bytes'

print('PASS 24 package combinations: mirrored trim, duplex pairing, cut sequence, and both order ZIPs.')
