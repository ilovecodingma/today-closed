import json, collections
from facilities import *
import stddata
for pk, fn in (('15013109', lib_rows), ('15013117', open_rows), ('15025450', waste_rows)):
    _, _, r = stddata.fetch(pk)
    o = fn(r)
    print(pk, len(r), '->', len(o), collections.Counter(x.get('cat') for x in o))
    if pk=='15013117':
        print([x['name'] for x in o if x['cat']=='pool'][:8], collections.Counter(x['sido'] for x in o).most_common(5))
    if pk=='15025450': print(len(set((x['sido'],x['sigungu']) for x in o)))
