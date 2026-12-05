import concurrent.futures, io, json, os, uuid
from pathlib import Path
from PIL import Image
from reportlab.pdfgen.canvas import Canvas
import subprocess
class Response:
    def __init__(self, data):
        self.content, _, code = data.rpartition(b"\n")
        self.status_code = int(code)
        self.text = self.content.decode(errors="replace")
    def json(self): return json.loads(self.text)
class Curl:
    def __getattr__(self, verb):
        def request(url, headers=None, timeout=30, data=None, **options):
            args = ["curl","--silent","--show-error","--max-time",str(timeout),"-X",verb.upper(),"-w","\n%{http_code}",url]
            head = dict(headers or {})
            if "json" in options:
                data = json.dumps(options["json"]).encode()
                head["Content-Type"] = "application/json"
            for k,v in head.items(): args += ["-H",k+": "+v]
            if data is not None: args += ["--data-binary","@-"]
            return Response(subprocess.run(args,input=data,capture_output=True,check=True).stdout)
        return request
requests=Curl()
base=os.environ['SPIRAL_STORAGE_URL'].rstrip('/')
origin={'Origin':'https://cartwala.in'}
timeout=40

def check(res,status):
    assert res.status_code==status,(res.status_code,res.text[:350])
    return res.json() if res.content else None

check(requests.get(base,headers={'Origin':'https://example.com'},timeout=timeout),403)
info={'size':'4×6','orientation':'Portrait','pages':10,'originalTypes':['image/jpeg','image/jpeg']}
heic_fixture = os.environ.get('SPIRAL_HEIC_FIXTURE')
if heic_fixture: info['originalTypes'].append('image/heic')
check(requests.post(base+'/sessions',headers=origin,json={**info,'pages':11},timeout=timeout),400)
session=check(requests.post(base+'/sessions',headers=origin,json=info,timeout=timeout),200)
id,token=session['id'],session['token']
print('Created test fixture:', id, flush=True)
path=base+'/sessions/'+id
auth={**origin,'Authorization':'Bearer '+token}
check(requests.get(path,headers=origin,timeout=timeout),401)
check(requests.get(path,headers={**origin,'Authorization':'Bearer '+str(uuid.uuid4())+str(uuid.uuid4())},timeout=timeout),404)
check(requests.get(base+'/sessions/'+str(uuid.uuid4()),headers=auth,timeout=timeout),404)
manifest={'design':'cw-1-1','originalNames':['qa-a.jpg','qa-b.jpg']}
if heic_fixture: manifest['originalNames'].append('qa-iphone.heic')
check(requests.post(path+'/seal',headers=auth,json=manifest,timeout=timeout),409)
data=io.BytesIO()
Image.new('RGB',(1200,1800),(145,56,174)).save(data,format='JPEG',dpi=(300,300))
jpg=data.getvalue()
pdf=io.BytesIO()
c=Canvas(pdf,pagesize=(288,432))
for i in range(12):
    c.drawString(30,50,f'Cartwala QA page {i}')
    c.showPage()
c.save()
files={"000-front-cover.jpg":jpg,"011-back-cover.jpg":jpg,"original-000.jpg":jpg,"original-001.jpg":jpg,"print.pdf":pdf.getvalue()}
files.update({f'{n:03}-page.jpg':jpg for n in range(1,11)})
if heic_fixture: files['original-002.heic'] = Path(heic_fixture).read_bytes()
check(requests.put(path+'/files/qa.txt',headers={**auth,'Content-Type':'text/plain'},data=b'qa',timeout=timeout),400)
check(requests.put(path+'/files/000-front-cover.jpg',headers={**auth,'Content-Type':'image/jpeg'},data=b'not a jpeg',timeout=timeout),415)
def put(item):
    name,body=item
    return check(requests.put(path+'/files/'+name,headers={**auth,'Content-Type':{'pdf':'application/pdf','heic':'image/heic'}.get(name.rsplit('.',1)[-1],'image/jpeg')},data=body,timeout=timeout),200)
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
    assert all(x['stored'] for x in executor.map(put, files.items()))
assert put(('000-front-cover.jpg', jpg))['stored']
assert check(requests.post(path+'/seal',headers=auth,json=manifest,timeout=timeout),200)['sealed']
assert check(requests.post(path+'/seal',headers=auth,json=manifest,timeout=timeout),200)['sealed']
assert set(check(requests.get(path,headers=auth,timeout=timeout),200)['files'])==set(files)|{'book.json'}
check(requests.put(path+'/files/000-front-cover.jpg',headers={**auth,'Content-Type':'image/jpeg'},data=jpg,timeout=timeout),409)
private=base.split('/functions/v1/')[0]+'/storage/v1/object/public/cartwala-spiral-private/'+id+'/000-front-cover.jpg'
public=requests.get(private,timeout=timeout)
assert public.status_code in (400,401,403,404),public.status_code
print(f'PASS live private storage: upload {len(files)} files, finalize, retry, denied anonymous access and invalid token, blocked writes after finalization.')
