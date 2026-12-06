"""Collect Spiral Photo Book production files into two ZIPs per Shopify order."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
import time
from urllib.parse import quote
from urllib.request import Request, urlopen
from uuid import UUID
from zipfile import ZIP_STORED, ZipFile

BUCKET = 'cartwala-spiral-private'
TYPES = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic'}
INSTRUCTIONS = """Spiral Photo Book — 13 x 19 inch sheets

Print the PDF at Actual Size (100%), duplex, flip on long edge.
Use the COVER STOCK pages for covers. Use INNER STOCK pages for the album sheets.
Feed each stock group as one duplex job, beginning on its FRONT page.
Confirm front/back crop registration on one test sheet before cutting production.
Trim on the crop marks. Keep the printed sheet order with sheet 1 on top.
After cutting, collect the stacks in front-side slot order (left to right, then top to bottom).
Keep each slot stack in sheet order, or sort by its P number before binding.
C1 is the front cover. Put the P stacks in sequence behind it, then C2 as the back cover.
The printable artwork reserves the 0.30-inch spiral gutter.
Bind with one clear, colourless protective sheet outside each printed cover. Do not print on them.
"""


def request_json(url, headers, document=None):
    body = json.dumps(document).encode() if document is not None else None
    with urlopen(Request(url, body, headers), timeout=60) as response:
        return json.load(response)


def storage_opener():
    origin = os.environ['SUPABASE_URL'].rstrip('/')
    if not re.fullmatch(r'https://[a-z0-9-]+\.supabase\.co', origin):
        raise ValueError('SUPABASE_URL must be the HTTPS Supabase project URL.')
    key = os.environ['SUPABASE_SERVICE_ROLE_KEY']
    headers = {'apikey': key}
    if not key.startswith('sb_secret_'):
        headers['Authorization'] = 'Bearer ' + key

    def open_file(book, name):
        return urlopen(Request(f'{origin}/storage/v1/object/authenticated/{BUCKET}/{book}/{quote(name)}',
                               headers=headers), timeout=120)

    return open_file


def orders(since):
    shop = os.environ['SHOPIFY_SHOP']
    version = os.environ['SHOPIFY_API_VERSION']
    if not re.fullmatch(r'[a-z0-9-]+\.myshopify\.com', shop) or not re.fullmatch(r'20\d\d-(01|04|07|10)', version):
        raise ValueError('Set SHOPIFY_SHOP and SHOPIFY_API_VERSION to the store domain and pinned API version.')
    url = f'https://{shop}/admin/api/{version}/graphql.json'
    headers = {'Content-Type': 'application/json', 'X-Shopify-Access-Token': os.environ['SHOPIFY_ADMIN_TOKEN']}

    def graphql(query, **variables):
        result = request_json(url, headers, {'query': query, 'variables': variables})
        if result.get('errors'):
            raise RuntimeError(f"Shopify order query failed: {result['errors'][0]['message']}")
        return result['data']

    after = None
    while True:
        page = graphql('''query($after:String,$query:String!){
          orders(first:50,after:$after,sortKey:CREATED_AT,query:$query){
            nodes{id name cancelledAt}
            pageInfo{hasNextPage endCursor}
          }
        }''', after=after, query=f'created_at:>={since}')['orders']
        for order in page['nodes']:
            if order['cancelledAt']:
                continue
            line_after = None
            ids = []
            while True:
                lines = graphql('''query($id:ID!,$after:String){
                  order(id:$id){lineItems(first:100,after:$after){
                    nodes{currentQuantity customAttributes{key value}}
                    pageInfo{hasNextPage endCursor}
                  }}
                }''', id=order['id'], after=line_after)['order']['lineItems']
                for line in lines['nodes']:
                    for attribute in line['customAttributes']:
                        if line['currentQuantity'] and attribute['key'] == '_SpiralBook':
                            ids.extend([str(UUID(attribute['value']))] * line['currentQuantity'])
                if not lines['pageInfo']['hasNextPage']:
                    break
                line_after = lines['pageInfo']['endCursor']
            if ids:
                yield order['id'].rsplit('/', 1)[-1], order['name'], ids
        if not page['pageInfo']['hasNextPage']:
            break
        after = page['pageInfo']['endCursor']


def copy_to_zip(archive, name, source):
    with archive.open(name, 'w', force_zip64=True) as destination:
        shutil.copyfileobj(source, destination, 1024 * 1024)


def package_order(directory, order_id, name, books, open_file):
    if not order_id.isdecimal():
        raise ValueError('Invalid order identifier.')
    stem = re.sub(r'[^a-zA-Z0-9_-]+', '', name)[:60] or order_id
    target = directory / f'{stem}-{order_id}'
    if target.exists():
        return target
    with tempfile.TemporaryDirectory(dir=directory, prefix='.spiral-') as staging:
        prepared = Path(staging) / 'complete'
        prepared.mkdir()
        with ZipFile(prepared / f'{stem}-print.zip', 'w', ZIP_STORED) as printer, \
                ZipFile(prepared / f'{stem}-original-photos.zip', 'w', ZIP_STORED) as originals:
            printer.writestr('READ-ME.txt', INSTRUCTIONS)
            for number, book in enumerate(books, 1):
                folder = f'book-{number:02d}'
                with open_file(book, 'book.json') as source:
                    manifest = json.load(source)
                if manifest['id'] != book:
                    raise ValueError('Book manifest does not match the order reference.')
                printer.writestr(f'{folder}/book.json', json.dumps(manifest, ensure_ascii=False, indent=2))
                with open_file(book, 'print.pdf') as source, tempfile.TemporaryFile() as pdf:
                    shutil.copyfileobj(source,pdf,1024*1024)
                    pdf.seek(0)
                    header = pdf.read(4096)
                    if b'/MediaBox [0 0 936 1368]' not in header:
                        raise ValueError(f'{folder} has a legacy trim-size PDF and needs a new imposed export.')
                    pdf.seek(0)
                    copy_to_zip(printer,f'{folder}/13x19-duplex.pdf',pdf)
                pairs = zip(manifest['originalNames'],manifest['originalTypes'],strict=True)
                for index,(name,mime) in enumerate(pairs):
                    name = re.sub(r'[\x00-\x1f<>:"/\\|?*]', '_',name).strip('. ')[:200]
                    with open_file(book,f'original-{index:03d}.{TYPES[mime]}') as source:
                        copy_to_zip(originals,f'{folder}/{index+1:03d}-{name or "photo."+TYPES[mime]}',source)
        try:
            prepared.rename(target)
        except OSError:
            if not target.is_dir():
                raise
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--since',required=True,help='First eligible order date (YYYY-MM-DD or ISO 8601 UTC).')
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--watch',type=int,metavar='SECONDS',help='Poll for new orders, optionally.')
    parser.add_argument('--book',type=UUID,help='Package one known private book for an offline print proof.')
    args = parser.parse_args()
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}Z)?',args.since):
        parser.error('--since must use YYYY-MM-DD or ISO 8601 UTC')
    if args.watch is not None and args.watch < 30:
        parser.error('--watch requires an interval of at least 30 seconds')
    args.output.mkdir(mode=0o700,parents=True,exist_ok=True)
    open_file = storage_opener()
    while True:
        failed = False
        try:
            queue = [('0','print-proof',[str(args.book)])] if args.book else orders(args.since)
            for order_id,name,books in queue:
                try:
                    package_order(args.output,order_id,name,books,open_file)
                except (OSError,KeyError,ValueError) as error:
                    failed = True
                    print(f'Order {order_id}: {error}',file=sys.stderr)
        except (OSError,RuntimeError,ValueError) as error:
            failed = True
            print(error,file=sys.stderr)
        if args.watch is None or args.book:
            return int(failed)
        time.sleep(args.watch)


if __name__ == '__main__':
    sys.exit(main())
