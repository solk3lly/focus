Foliate JS 1.0.1 from the npm package foliate-js. Only reader modules and their bundled dependencies are included. Both frame constructors use the Dot & Dash sandbox policy. Keep these changes on upgrade. The host sanitizes section blobs before rendering.
The renderer assigns sanitized section HTML via srcdoc so WebKit needs no blob navigation permission.
The paginator ignores late resize and font callbacks after its frame detaches.
