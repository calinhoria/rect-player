// Rect Player in the Zepp app on the phone: how to install the phone app, how to use it, and how the last transfer went.
// The Zepp app shows this page in a web view that ignores downloads and links to other apps. Only Android's own intent: links
// get out of it (tried with Zepp 10.11 on Android 16), so both buttons are such links.
const PAGE = 'github.com/calinhoria/rect-player/releases/latest'
const APK = `intent://${PAGE}/download/rect-player.apk#Intent;scheme=https;action=android.intent.action.VIEW;end`
const OPEN = 'intent://open#Intent;scheme=rectplayer;package=com.rectplayer.phone;end'

AppSettingsPage({
  build({ settingsStorage: st }) {
    const card = { background: '#ffffff', borderRadius: '14px', padding: '16px', marginBottom: '12px', fontSize: '15px', lineHeight: '22px', color: '#26262c' }
    const main = { display: 'block', background: '#e5484d', color: '#ffffff', borderRadius: '12px', fontSize: '16px', fontWeight: '600', textAlign: 'center', padding: '12px', marginTop: '12px' }
    const second = { ...main, background: '#ececf0', color: '#26262c' }
    const head = (t) => View({ style: { fontSize: '17px', fontWeight: '600', marginBottom: '6px' } }, [t])
    const lines = (t) => t.split('\n').map((l) => View({}, [l]))
    const link = (source, t, style) => Link({ source }, [View({ style }, [t])])
    const status = st.getItem('status') || ''
    return View({ style: { padding: '16px', background: '#f3f3f6', minHeight: '100vh' } }, [
      View({ style: card }, [head('1. The phone app'),
        ...lines('Rect Player for Android converts your videos for the watch. Install it once: tap the button, your browser downloads it. Open the downloaded file and allow the installation if Android asks.'),
        link(APK, 'Install the Android app', main),
        link(OPEN, 'Open the Android app', second),
        View({ style: { fontSize: '13px', color: '#6b6b75', marginTop: '10px' } }, ['Or open this address in a browser: ' + PAGE])]),
      View({ style: card }, [head('2. Your videos'), ...lines('In the Android app tap "Add videos", or share a video to Rect Player from another app. The three dots of a video take it off the watch, rename or delete it; a long press selects several.')]),
      View({ style: card }, [head('3. The watch'), ...lines('Open Rect Player on the watch and tap Sync. It fetches new videos and deletes the ones you removed. Keep it open until it is done.')]),
      ...(status ? [View({ style: card }, [head('Last transfer'), ...lines(status)])] : []),
    ])
  },
})
