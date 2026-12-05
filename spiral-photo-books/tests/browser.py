from pathlib import Path
from io import BytesIO
import base64, itertools, json, os, re, tempfile
from PIL import Image
from pypdf import PdfReader
from playwright.sync_api import sync_playwright, expect

theme = Path(__file__).resolve().parents[1]/'theme'
workspace = tempfile.TemporaryDirectory(prefix='cartwala-spiral-qa-')
qa = Path(workspace.name)
raw = (theme/'snippets/cartwala-spiral-editor.liquid').read_text()
markup = re.sub(r'{%.*?%}', '', raw.split('{% enddoc %}')[1], flags=re.S)
assets = theme/'assets'
styles = (assets/'cartwala-spiral.css').read_text()
scripts = ''.join(f'<script>{(assets/f"cartwala-spiral{suffix}.js").read_text()}</script>'
    for suffix in ['-designs','-render','-print',''])
sheet = base64.b64encode((assets/'cartwala-spiral-samples.webp').read_bytes()).decode()
def image_url(name):
    return 'data:image/webp;base64,' + base64.b64encode((assets/name).read_bytes()).decode()
wire = image_url('cartwala-spiral-wire.webp')
hero = image_url('cartwala-spiral-hero.webp')
baby_path = assets/'cartwala-spiral-baby.webp'
baby = image_url(baby_path.name) if baby_path.exists() else ''
markup = re.sub(r"\{\{[^}]+cartwala-spiral-hero.webp[^}]+\}\}", hero, markup)
local_form = f'<section class="cwsp" data-cw-spiral data-coil="{wire}" data-baby-samples="{baby}" data-sample-sheet="data:image/webp;base64,{sheet}" data-cart-root="/" data-backend="">{markup}</section>'
doc = '<!doctype html><meta charset="UTF-8"><meta name="viewport" content="width=device-width"><style>body{margin:0}' + styles + '</style>' + local_form + scripts
(qa/'demo.html').write_text(doc)
photos = []
for i in range(4):
    img = Image.new('RGB',(1200+i*40,1800-i*50), (100+i*25,110+i*20,120+i*10))
    data = BytesIO()
    img.save(data,format='JPEG')
    photos.append(dict(name=f'fixture-{i}.jpg',mimeType='image/jpeg',buffer=data.getvalue()))
selected = [dict(photos[0],mimeType='')]
for format in ('PNG','WEBP'):
    data = BytesIO()
    Image.new('RGB',(600,450),(33,140,210)).save(data,format=format)
    selected.append(dict(name='phone.'+format.lower(),mimeType='image/'+format.lower(),buffer=data.getvalue()))
selected.insert(1,dict(name='damaged.jpg',mimeType='image/jpeg',buffer=b'broken'))
heic_path = os.environ.get('SPIRAL_HEIC_FIXTURE')
heic_script = os.environ.get('SPIRAL_HEIC_SCRIPT')
replacement = dict(name='iphone.heic',mimeType='',buffer=Path(heic_path).read_bytes()) if heic_path else photos[3]
prices = [[199,299,399],[349,499,699],[499,699,999],[649,899,1299]]
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('SPIRAL_CHROMIUM'),args=['--no-sandbox'])
    for viewport in [{'width':1440,'height':1000},{'width':390,'height':844}]:
        page = browser.new_page(viewport=viewport,accept_downloads=True,has_touch=viewport['width']<500,is_mobile=viewport['width']<500)
        if heic_script:
            page.route('https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/iife/heic-to.js',
                lambda route: route.fulfill(path=heic_script, content_type='application/javascript',
                    headers={'Access-Control-Allow-Origin':'*'}))
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        remote=os.environ.get('SPIRAL_PREVIEW_URL')
        if remote:
            page.goto(remote,wait_until='domcontentloaded')
            expect(page.locator('[data-cw-spiral]')).to_be_visible(timeout=15000)
        else:
            page.goto('file://' + str(qa/'demo.html'))
        loc=lambda name:page.locator(f'[data-{name}]')
        expect(loc('designs').locator('button')).to_have_count(10)
        assert loc('filters').locator('button').count()==8
        ids=set()
        for group in ['Birthday','Love','Wedding','Baby & Barasala','Anniversary','Family','Friendship','Travel']:
            loc('filters').get_by_role('button',name=group,exact=True).click()
            cards=loc('designs').get_by_role('button')
            assert cards.count()==10
            ids.update(cards.all_text_contents())
            art = cards.locator('canvas')
            page.wait_for_function('''[...document.querySelectorAll('[data-designs] canvas')].every(c => new Set(c.getContext("2d").getImageData(c.width*.4,c.height*.3,12,12).data).size > 25)''')
        assert len(ids)==80
        loc('designs').get_by_role('button',name='Weekend Away').click()
        for o,n,s in itertools.product(['Portrait','Landscape'],[10,20,30,40],['4×6','6×9','8×12']):
            loc('orientation').select_option(o)
            loc('pages').select_option(str(n))
            loc('size').select_option(s)
            price=f"₹{prices[[10,20,30,40].index(n)][['4×6','6×9','8×12'].index(s)]:,}"
            expect(loc('price')).to_have_text(price)
            assert loc('page').locator('option').count()==n+2
            w,h=loc('page-canvas').evaluate('(c) => [c.width,c.height]')
            assert (w/h)==(1.5 if o=='Landscape' else 2/3)
        loc('size').select_option('8×12' if viewport['width']==1440 else '4×6')
        loc('pages').select_option('40' if viewport['width']==1440 else '10')
        loc('orientation').select_option('Landscape' if viewport['width']==1440 else 'Portrait')
        cover_before = loc('page-canvas').evaluate('(c) => c.toDataURL()')
        loc('start-design').click()
        expect(loc('stage-title')).to_have_text('Book setup')
        loc('photos-per-page').select_option('6')
        loc('next-upload').click()
        expect(loc('stage-title')).to_have_text('Upload photos')
        expect(loc('create-album')).to_be_disabled()
        with page.expect_file_chooser() as chooser:
            loc('upload-button').click()
        collage = [dict(photos[i % 4],name=f'event-{i}.jpg') for i in range(5)]
        chooser.value.set_files(selected + collage)
        expect(loc('photo-count')).to_contain_text('8 of')
        expect(loc('status')).to_contain_text('damaged.jpg')
        assert loc('uploads').locator('canvas').count()==8
        loc('create-album').click()
        expect(loc('stage-title')).to_have_text('Edit album')
        assert cover_before != loc('page-canvas').evaluate('(c) => c.toDataURL()')
        loc('page').select_option('1')
        assert loc('slot').locator('option').count()==6
        loc('page').select_option('0')
        loc('auto').click()
        expect(loc('status')).to_contain_text('upload order')
        loc('name').fill('Our Trip')
        loc('date').fill('5 December 2026')
        loc('message').fill('The best memories from our trip.')
        before=loc('page-canvas').evaluate('(c) => c.toDataURL()')
        loc('rotate').click()
        loc('zoom').evaluate("(e)=>{e.value=2; e.dispatchEvent(new Event('input',{bubbles:true}))}")
        loc('pan-y').evaluate("(e)=>{e.value=55; e.dispatchEvent(new Event('input',{bubbles:true}))}")
        assert before!=loc('page-canvas').evaluate('(c) => c.toDataURL()')
        loc('reset').click()
        assert before==loc('page-canvas').evaluate('(c) => c.toDataURL()')
        with page.expect_file_chooser() as chooser:
            loc('replace-button').click()
        chooser.value.set_files(replacement)
        expect(loc('status')).to_contain_text('Photo replaced',timeout=20000)
        loc('save').click()
        expect(loc('preview')).to_be_visible()
        expect(loc('flip-label')).to_have_text('Front cover')
        loc('flip-next').click()
        expect(loc('flip-label')).to_have_text('Page 1')
        assert loc('spread').get_attribute('data-open-spread') == ''
        loc('jpg-page').select_option('2')
        with page.expect_download() as download:
            loc('jpg').click()
        d=download.value
        assert d.suggested_filename=='002-page.jpg'
        size=(3600,2400) if viewport['width']==1440 else (1200,1800)
        with Image.open(d.path()) as image:
            assert image.size==size
            assert image.info['dpi']==(300,300)
        with page.expect_download() as download:
            loc('original').select_option('0')
        assert download.value.suggested_filename==replacement['name']
        assert Path(download.value.path()).read_bytes()==replacement['buffer']
        with page.expect_download(timeout=150000) as download:
            loc('pdf').click()
        out=qa/f"sample-{viewport['width']}.pdf"
        download.value.save_as(out)
        reader=PdfReader(out)
        assert len(reader.pages)==(42 if viewport['width']==1440 else 12)
        assert all((float(x.mediabox.width),float(x.mediabox.height))==(size[0]/300*72,size[1]/300*72) for x in reader.pages)
        for pdf_page in reader.pages:
            image=pdf_page['/Resources']['/XObject']['/Img'].get_object()
            assert (image['/Width'],image['/Height'])==size
        loc('cart').click()
        expect(loc('preview-status')).to_contain_text('Demo cart item added')
        expect(loc('cart')).to_be_disabled()
        loc('edit').click()
        expect(loc('preview')).not_to_be_visible()
        expect(loc('album-editor')).to_be_visible()
        loc('editor-close').click()
        loc('product-back').click()
        loc('filters').get_by_role('button',name='Baby & Barasala',exact=True).click()
        loc('designs').get_by_role('button').first.click()
        loc('sample').click()
        expect(loc('preview')).to_be_visible()
        expect(loc('quality')).to_contain_text('Sample album')
        expect(loc('cart')).to_be_hidden()
        expect(loc('original')).to_be_hidden()
        loc('flip-next').click()
        expect(loc('flip-label')).to_have_text('Page 1')
        assert loc('flip-right').evaluate('(c) => new Set(c.getContext("2d").getImageData(c.width*.4,c.height*.25,16,16).data).size > 25')
        for _ in range((40 if viewport['width']==1440 else 10)//2+1):
            loc('flip-next').click()
        expect(loc('flip-label')).to_have_text('Back cover')
        loc('edit').click()
        assert loc('photo-count').text_content().startswith('8 of')
        assert not errors, errors
        page.close()
        print(f'PASS {viewport["width"]} px: 80 filled covers and example albums, 24 prices, mixed upload/edit, original bytes, 300 DPI JPG, {len(reader.pages)}-page PDF, flipbook and simulated cart.', flush=True)
    page = browser.new_page()
    checkout_url = 'https://store.test'
    api = 'https://upload.test'
    variant = {'id':'68920315478201', 'size':'4×6', 'pages':'10', 'orientation':'Portrait', 'price':19900, 'available':True}
    hosted = doc.replace('<p class="cwsp-muted" data-demo>Preview mode. Add to Cart simulates a cart item.</p>', '')
    hosted = hosted.replace('data-backend="">', f'data-backend="{api}"><script type="application/json" data-variants>{json.dumps([variant])}</script>')
    book_id='11111111-2222-4333-a444-555555555555'
    uploaded=set()
    cart_items=[]
    post_count=[]
    def route(route):
        request=route.request
        url=request.url
        def body(data, status=200):
            route.fulfill(status=status, json=data, headers={
                'Access-Control-Allow-Origin':checkout_url,
                'Access-Control-Allow-Headers':'authorization,content-type',
                'Access-Control-Allow-Methods':'POST, PUT, GET, OPTIONS'})
        if request.method == 'OPTIONS': return body({},204)
        if url == checkout_url + '/': return route.fulfill(content_type='text/html', body=hosted)
        if url == api + '/sessions':
            assert request.post_data_json['pages'] == 10
            assert request.post_data_json['originalTypes'] == ['image/jpeg'] * 2
            return body({'id':book_id,'token':'qa-token'})
        if url.startswith(api + '/sessions/' + book_id):
            assert request.header_value('authorization') == 'Bearer qa-token'
            if url.endswith('/seal'):
                assert uploaded - {'book.json'} == {'000-front-cover.jpg','011-back-cover.jpg','print.pdf',
                    'original-000.jpg','original-001.jpg'} | {f'{n:03}-page.jpg' for n in range(1,11)}
                assert request.post_data_json['originalNames']==['fixture-0.jpg','fixture-1.jpg']
                uploaded.add('book.json')
                return body({'id':book_id,'sealed':True})
            if '/files/' in url:
                name=url.rsplit('/',1)[1]
                data=request.post_data_buffer
                assert data.startswith(b'%PDF-' if name.endswith('.pdf') else b'\xff\xd8\xff')
                uploaded.add(name)
                return body({'stored':True})
            return body({'files':list(uploaded)})
        if url == checkout_url + '/cart/add.js':
            [item]=request.post_data_json['items']
            assert item['id']==variant['id'] and item['quantity']==1
            assert item['properties']=={'_SpiralBook':book_id,'Design':'Cake & Candles'}
            assert 'book.json' in uploaded
            cart_items.append(item)
            post_count.append(1)
            return route.abort('failed')
        if url == checkout_url + '/cart.js': return body({'items':cart_items})
        if url == checkout_url + '/cart': return route.fulfill(content_type='text/html',body='Cart')
        return route.abort()
    page.route('**/*', route)
    page.goto(checkout_url + '/')
    page.locator('[data-designs] button').first.click()
    page.locator('[data-start-design]').click()
    page.locator('[data-next-upload]').click()
    page.locator('[data-upload]').set_input_files(photos[:2])
    expect(page.locator('[data-photo-count]')).to_contain_text('2 of')
    page.locator('[data-create-album]').click()
    page.locator('[data-save]').click()
    page.locator('[data-cart]').click()
    expect(page.locator('[data-preview-status]')).to_contain_text('Failed to fetch',timeout=30000)
    page.locator('[data-cart]').click()
    page.wait_for_url(checkout_url + '/cart')
    assert len(post_count)==1
    print('PASS purchase path with Shopify cart fixture: private uploads, order reference, variant, and ambiguous retry deduplication.')
    browser.close()
