// Static, same-origin module worker; no user input or project access.
self.onmessage=event=>{if(event.data===21)self.postMessage(42)}
