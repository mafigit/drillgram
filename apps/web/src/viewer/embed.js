// Drillgram's viewer in a page of your own (J80):
//
//   <script src="drillgram/embed.js"></script>
//   <div data-drillgram="diagrams/architecture.json" style="height: 600px"></div>
//
// Each element gets the viewer (viewer.html, next to this script) in a frame of its size, so
// the page's styles and the viewer's stay apart. The file's address is read as the page reads
// links. Plain script, no module: it must run wherever a page puts it.
;(function () {
  var script = document.currentScript
  var viewer = new URL('viewer.html', script && script.src ? script.src : document.baseURI)
  var frames = []

  function mount(element) {
    if (element.querySelector('iframe[data-drillgram-frame]')) return
    var address = new URL(viewer.href)
    address.searchParams.set('src', new URL(element.getAttribute('data-drillgram'), document.baseURI).href)
    var frame = document.createElement('iframe')
    frame.setAttribute('data-drillgram-frame', '')
    frame.src = address.href
    frame.title = element.getAttribute('data-title') || 'Diagram'
    frame.loading = 'lazy'
    frame.allow = 'fullscreen; clipboard-write'
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0'
    // An element without a height of its own would show nothing.
    if (element.clientHeight === 0) frame.style.height = '480px'
    element.appendChild(frame)
    frames.push(frame)
  }

  function mountAll() {
    var elements = document.querySelectorAll('[data-drillgram]')
    for (var i = 0; i < elements.length; i++) mount(elements[i])
  }

  // The viewer says what the diagrams are called: the frame is named after them.
  window.addEventListener('message', function (event) {
    var said = event.data
    if (!said || said.type !== 'drillgram:title' || typeof said.title !== 'string') return
    for (var i = 0; i < frames.length; i++) {
      if (frames[i].contentWindow === event.source && !frames[i].parentNode.getAttribute('data-title')) frames[i].title = said.title
    }
  })

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll)
  else mountAll()
  window.Drillgram = { mount: mountAll }
})()
