'use strict';
function sendState(win,state){
 if(!win||win.isDestroyed())return;
 const contents=win.webContents;
 if(!contents||contents.isDestroyed())return;
 contents.send('rb4-state',state);
}
module.exports={sendState};
