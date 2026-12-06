from pathlib import Path
from io import BytesIO
import base64, itertools, json, os, re, tempfile
from PIL import Image, ImageDraw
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
    for suffix in ['-designs','-render','-crop','-print',''])
sheet = base64.b64encode((assets/'cartwala-spiral-samples.webp').read_bytes()).decode()
def image_url(name):
    return 'data:image/webp;base64,' + base64.b64encode((assets/name).read_bytes()).decode()
wire = image_url('cartwala-spiral-wire.webp')
hero = image_url('cartwala-spiral-hero.webp')
baby_path = assets/'cartwala-spiral-baby.webp'
baby = image_url(baby_path.name) if baby_path.exists() else ''
markup = re.sub(r"\{\{[^}]+cartwala-spiral-hero.webp[^}]+\}\}", hero, markup)
cover_sheets = '|'.join(image_url(f'cartwala-spiral-covers-{n}.webp') for n in range(1,5))
local_form = f'<section class="cwsp" data-cw-spiral data-scene="{image_url('cartwala-spiral-studio-scenes.webp')}" data-cover-sheets="{cover_sheets}" data-pink-party="{image_url('cartwala-spiral-pink-party.webp')}" data-birthday-people="{image_url('cartwala-spiral-birthday-people.webp')}" data-coil="{wire}" data-baby-samples="{baby}" data-sample-sheet="data:image/webp;base64,{sheet}" data-cart-root="/" data-backend="">{markup}</section>'
doc = '<!doctype html><meta charset="UTF-8"><meta name="viewport" content="width=device-width"><style>body{margin:0}' + styles + '</style>' + local_form + scripts
(qa/'demo.html').write_text(doc)
photos = []
for i in range(4):
    img = Image.new('RGB',(1200+i*40,1800-i*50), (100+i*25,110+i*20,120+i*10))
    ink=ImageDraw.Draw(img)
    for x in range(0,img.width,150):
        ink.rectangle((x,x%450,x+95,img.height-130+x%100),fill=(115+x%125,44+i*27,77+x%160))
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
        page.wait_for_function('''() => {
          const c=document.querySelectorAll('[data-designs] canvas')[1];
          return c && new Set(c.getContext("2d").getImageData(c.width*.26,c.height*.12,c.width*.48,c.height*.54).data).size>45;
        }''')
        assert loc('filters').locator('button').count()==8
        ids=set()
        cover_centers=set()
        for group in ['Birthday','Love','Wedding','Baby & Barasala','Anniversary','Family','Friendship','Travel']:
            loc('filters').get_by_role('button',name=group,exact=True).click()
            cards=loc('designs').get_by_role('button')
            assert cards.count()==10
            ids.update(cards.all_text_contents())
            assert len(set(cards.locator('[data-book-scene]').evaluate_all('(cards)=>cards.map(card=>card.dataset.bookScene)')))==3
            art = cards.locator('canvas')
            # Distinct sample art, independent of the cover title.
            cover_centers.update(art.evaluate_all('''canvases => canvases.map(c => {
              const a=c.getContext("2d").getImageData(c.width*.35,c.height*.28,c.width*.3,c.height*.37).data;
              return Array.from(a).join(",");
            })'''))
            page.wait_for_function('''[...document.querySelectorAll('[data-designs] canvas')].every(c => new Set(c.getContext("2d").getImageData(c.width*.30,c.height*.15,c.width*.4,c.height*.52).data).size > 25)''')
        assert len(ids)==80 and len(cover_centers)==80
        assert page.evaluate('''() => {
          const source=document.createElement('canvas');
          source.width=160; source.height=320;
          const c=source.getContext('2d');
          c.fillStyle='#008880'; c.fillRect(0,0,160,320);
          c.fillStyle='#ff0000'; c.fillRect(0,0,160,20);
          c.fillStyle='#0000ff'; c.fillRect(0,300,160,20);
          const cover=document.createElement('canvas');
          CartwalaSpiralRender.draw(cover,600,400,{design:CartwalaSpiralDesigns[0],pages:10,
            photos:[{image:source}],assignments:[[0]],dimensions:[6,4]},0);
          const pixels=cover.getContext('2d').getImageData(20,20,560,275).data;
          let red=0,blue=0;
          for(let i=0;i<pixels.length;i+=4) {
            if (pixels[i]>245&&pixels[i+1]<10&&pixels[i+2]<10) red++;
            if (pixels[i]<10&&pixels[i+1]<10&&pixels[i+2]>245) blue++;
          }
          return red>300 && blue>300;
        }''')
        loc('filters').get_by_role('button',name='Wedding',exact=True).click()
        assert loc('designs').evaluate('''grid => [...grid.querySelectorAll('.cwsp-card-picture')].every(scene => {
            const outer = scene.getBoundingClientRect();
            const cover = scene.querySelector('canvas').getBoundingClientRect();
            return cover.left > outer.left + 2 && cover.right < outer.right - 2
                && cover.top > outer.top + 2 && cover.bottom < outer.bottom - 2;
        })''')
        loc('filters').get_by_role('button',name='Birthday',exact=True).click()
        loc('designs').get_by_role('button',name='Pink Party').click()
        loc('orientation').select_option('Landscape')
        assert loc('product-cover').evaluate('''c => {
           const scene = c.closest('.cwsp-product-scene').getBoundingClientRect();
           const book = c.getBoundingClientRect();
           return book.left > scene.left + 8 && book.right < scene.right - 8 && c.width / c.height === 1.5;
        }''')
        loc('product-back').click()
        loc('filters').get_by_role('button',name='Travel',exact=True).click()
        assert page.evaluate("""() => {
          const {draw} = CartwalaSpiralRender;
          const signatures = new Set();
          for (const design of CartwalaSpiralDesigns.filter((_,i)=>i%10===0)) {
            const canvas = document.createElement('canvas');
            const book = {design,pages:10,dimensions:[6,4],assignments:[],photos:[]};
            for (const face of ['front-inside','back-inside',2]) {
              draw(canvas,600,400,book,face);
              const ctx = canvas.getContext('2d');
              const region = ctx.getImageData(160,93,280,170).data;
              const colors = new Set();
              for (let pixel=0; pixel<region.length; pixel+=4) {
                colors.add(region.slice(pixel,pixel+3).join(','));
              }
              if (colors.size < 40) return false;
              signatures.add(canvas.toDataURL());
            }
          }
          return signatures.size === 24;
        }""")
        loc('designs').get_by_role('button',name='Weekend Away').click()
        assert page.get_by_text('Clear protective sheets included.',exact=True).is_visible()
        assert page.get_by_text('Shown beside a 30 cm school ruler for scale.',exact=True).is_visible()
        layouts = page.locator('[data-size-example]')
        for orientation, expected in [('Portrait',['4 × 6 in','6 × 9 in','8 × 12 in']),
                                      ('Landscape',['6 × 4 in','9 × 6 in','12 × 8 in'])]:
            loc('orientation').select_option(orientation)
            assert layouts.locator('strong').all_text_contents()==expected
            boxes=layouts.locator('.cwsp-size-outline').evaluate_all(
                '(items)=>items.map(e=>[e.offsetWidth,e.offsetHeight])')
            assert all((w>h)==(orientation=='Landscape') for w,h in boxes)
            assert [pair[0] for pair in boxes]==sorted(pair[0] for pair in boxes)
        for orientation in ['Portrait','Landscape']:
            loc('orientation').select_option(orientation)
            widths = []
            for size, dimensions in [('4×6',(4,6)),('6×9',(6,9)),('8×12',(8,12))]:
                loc('size').select_option(size)
                w,h = dimensions[::-1] if orientation=='Landscape' else dimensions
                expect(loc('mock-width')).to_have_text(f'{w} in wide')
                expect(loc('mock-height')).to_have_text(f'{h} in tall')
                box=loc('product-cover').bounding_box()
                widths.append(box['width'])
                ruler=loc('mock-reference').bounding_box()
                assert abs(ruler['width']/box['width']-12.05/w)<.03
                assert abs(ruler['height']/box['height']-1/h)<.02
                assert ruler['y'] > box['y']+box['height']
                assert loc('mock-reference').locator('span').all_text_contents()==['0','5','10','15','20','25','30']
                width_label=loc('mock-width').bounding_box()
                assert width_label['y']+width_label['height'] <= ruler['y']
                assert abs(box['width']/box['height']-w/h)<.025
                scene=loc('product-cover').locator('xpath=ancestor::*[contains(@class,"cwsp-product-scene")]').bounding_box()
                for ruler in [loc('mock-width'),loc('mock-height')]:
                    label=ruler.bounding_box()
                    assert label['x']>=scene['x'] and label['y']>=scene['y']
                    assert label['x']+label['width']<=scene['x']+scene['width']
                    assert label['y']+label['height']<=scene['y']+scene['height']
            assert abs(widths[1]/widths[0]-1.5)<.03 and abs(widths[2]/widths[0]-2)<.03
        for o,n,s in itertools.product(['Portrait','Landscape'],[10,20,30,40],['4×6','6×9','8×12']):
            loc('orientation').select_option(o)
            loc('pages').select_option(str(n))
            loc('size').select_option(s)
            price=f"₹{prices[[10,20,30,40].index(n)][['4×6','6×9','8×12'].index(s)]:,}"
            expect(loc('price')).to_have_text(price)
            w,h=loc('product-cover').evaluate('(c) => [c.width,c.height]')
            assert (w/h)==(1.5 if o=='Landscape' else 2/3)
        loc('size').select_option('8×12' if viewport['width']==1440 else '4×6')
        loc('pages').select_option('40' if viewport['width']==1440 else '10')
        loc('orientation').select_option('Landscape' if viewport['width']==1440 else 'Portrait')
        loc('start-design').click()
        expect(loc('stage-title')).to_have_text('Your Book')
        loc('album-editor').get_by_role('button',name='6 per page',exact=True).click()
        loc('album-editor').get_by_role('button',name='Landscape · Wide' if viewport['width']==1440 else 'Portrait · Tall',exact=True).click()
        loc('next-upload').click()
        expect(loc('stage-title')).to_have_text('Upload Photos')
        expect(loc('create-album')).to_be_disabled()
        with page.expect_file_chooser() as chooser:
            loc('upload-button').click()
        collage = [dict(photos[i % 4],name=f'event-{i}.jpg') for i in range(5)]
        chooser.value.set_files(selected + collage)
        expect(loc('photo-count')).to_contain_text('8 of')
        expect(loc('status')).to_contain_text('damaged.jpg')
        assert loc('uploads').locator('canvas').count()==8
        loc('create-album').click()
        expect(loc('stage-title')).to_have_text('Edit Your Book')
        assert loc('edit-spreads').locator('canvas').count() in (14,44)
        loc('album-editor').get_by_role('button',name='Arrange',exact=True).click()
        loc('auto').click()
        loc('album-editor').get_by_role('button',name='Options',exact=True).click()
        expect(loc('status')).to_contain_text('upload order')
        loc('name').fill('Our Trip')
        loc('date').fill('5 December 2026')
        loc('message').fill('The best memories from our trip.')
        front=loc('edit-spreads').get_by_role('button',name='Adjust photo 1 on front cover',exact=True)
        front.click()
        expect(loc('photo-tools')).to_be_visible()
        assert page.locator('dialog[open]').count()==1
        surface=front.locator('..').locator('..').locator('canvas')
        before=surface.evaluate('(c) => c.toDataURL()')
        box=front.bounding_box()
        cx,cy=box['x']+box['width']/2,box['y']+box['height']/2
        if viewport['width']>500:
            page.mouse.move(cx,cy)
            page.mouse.wheel(0,-750)
        else:
            touch=page.context.new_cdp_session(page)
            def fingers(offset):
                return [dict(x=cx-offset,y=cy,id=0),dict(x=cx+offset,y=cy,id=1)]
            touch.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':fingers(12)})
            touch.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':fingers(36)})
            touch.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        page.wait_for_function("Number(document.querySelector('[data-inline-zoom]').value)>1.4")
        page.wait_for_function("(before) => document.querySelector('[data-edit-spreads] .cwsp-studio-side:nth-child(2) canvas').toDataURL()!==before",arg=before)
        zoomed=surface.evaluate('(c) => c.toDataURL()')
        if viewport['width']>500:
            page.mouse.move(cx,cy)
            page.mouse.down()
            page.mouse.move(cx+36,cy+26,steps=4)
            page.mouse.up()
            page.wait_for_function("(before) => document.querySelector('[data-edit-spreads] .cwsp-studio-side:nth-child(2) canvas').toDataURL()!==before",arg=zoomed)
        loc('inline-rotate').click()
        expect(loc('inline-zoom')).not_to_have_value('1')
        loc('inline-reset').click()
        expect(loc('inline-zoom')).to_have_value('1')
        with page.expect_file_chooser() as chooser:
            loc('inline-change').click()
        chooser.value.set_files(replacement)
        expect(loc('photo-feedback')).to_be_empty(timeout=20000)
        loc('inline-zoom').evaluate("(e)=>{e.value=2; e.dispatchEvent(new Event('input',{bubbles:true}))}")
        loc('save').click()
        expect(loc('preview')).to_be_visible()
        expect(loc('flip-label')).to_have_text('Front cover')
        cropped=loc('flip-left').evaluate('(c) => c.toDataURL()')
        loc('preview').get_by_role('button',name='Adjust photo 1 on front cover',exact=True).click()
        assert page.locator('dialog[open]').count()==2
        expect(loc('inline-zoom')).to_have_value('2')
        loc('photo-tools').locator('summary').click()
        loc('inline-brightness').evaluate("(e)=>{e.value=115; e.dispatchEvent(new Event('input',{bubbles:true}))}")
        assert cropped!=loc('flip-left').evaluate('(c) => c.toDataURL()')
        loc('downloads').locator('summary').click()
        with page.expect_download() as cover_download:
            loc('jpg').click()
        cover_jpg=Path(cover_download.value.path()).read_bytes()
        loc('flip-next').click()
        expect(loc('flip-label')).to_have_text('Inside front cover · Page 1')
        assert loc('spread').get_attribute('data-open-spread') == ''
        pixels = loc('flip-left').evaluate('(c) => Array.from(c.getContext("2d").getImageData(c.width/2,c.height/2,1,1).data)')
        assert max(pixels[:3])-min(pixels[:3]) >= 4, pixels
        loc('jpg-page').select_option('front-inside')
        with page.expect_download() as inside:
            loc('jpg').click()
        assert inside.value.suggested_filename == 'front-inside-cover.jpg'
        inside_jpg = Path(inside.value.path()).read_bytes()
        loc('jpg-page').select_option('back-inside')
        with page.expect_download() as inside_back:
            loc('jpg').click()
        assert inside_back.value.suggested_filename == 'back-inside-cover.jpg'
        inside_back_jpg = Path(inside_back.value.path()).read_bytes()
        assert inside_back_jpg != inside_jpg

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
        assert len(reader.pages)==(44 if viewport['width']==1440 else 14)
        with page.expect_download() as imposed:
            loc('sheet-pdf').click()
        sheets=PdfReader(imposed.value.path())
        assert all((float(p.mediabox.width),float(p.mediabox.height))==(936,1368) for p in sheets.pages)
        assert 'COVER STOCK' in sheets.pages[0].extract_text()
        assert 'INNER STOCK' in sheets.pages[-1].extract_text()
        cover_image=reader.pages[0]['/Resources']['/XObject']['/Img'].get_object()
        assert cover_image.get_data()==cover_jpg
        assert reader.pages[1]['/Resources']['/XObject']['/Img'].get_data()==inside_jpg
        assert reader.pages[-2]['/Resources']['/XObject']['/Img'].get_data()==inside_back_jpg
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
        expect(loc('flip-label')).to_have_text('Inside front cover · Page 1')
        assert loc('flip-right').evaluate('(c) => new Set(c.getContext("2d").getImageData(c.width*.2,c.height*.18,c.width*.6,c.height*.62).data).size > 25')
        for _ in range((40 if viewport['width']==1440 else 10)//2+1):
            loc('flip-next').click()
        expect(loc('flip-label')).to_have_text('Back cover')
        loc('edit').click()
        assert loc('photo-count').text_content().startswith('8 of')
        page.reload()
        loc('designs').get_by_role('button').first.click()
        loc('start-design').click()
        expect(loc('resume-yes')).to_be_visible()
        loc('resume-yes').click()
        expect(loc('stage-title')).to_have_text('Edit Your Book',timeout=20000)
        expect(loc('name')).to_have_value('Our Trip')
        assert loc('photo-count').text_content().startswith('8 of')
        assert not errors, errors
        page.close()
        print(f'PASS {viewport["width"]} px: 80 covers, 24 prices, in-place mouse or pinch crop, reset, original bytes, identical 300 DPI JPG/PDF cover artwork, {len(reader.pages)}-page PDF, flipbook and simulated cart.', flush=True)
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
