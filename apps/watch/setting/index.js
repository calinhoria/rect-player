// Rect Player in the Zepp app on the phone: upload a video, send clips to the watch.
const mb = (b) => (b / 1048576).toFixed(1) + ' MB'
const time = (s) => Math.floor(s / 60) + ':' + ('0' + Math.floor(s % 60)).slice(-2)

AppSettingsPage({
  build({ settingsStorage: st }) {
    const get = (k) => st.getItem(k) || ''
    const run = (c) => st.setItem('cmd', JSON.stringify({ ...c, at: Date.now() })) // the time makes every command a change
    let clips = []
    try { clips = JSON.parse(get('clips') || '[]') } catch (e) {}
    let url = String(get('studio')).replace(/^"|"$/g, '').trim()
    if (url && !/^https?:\/\//.test(url)) url = 'http://' + url
    const grey = { fontSize: '14px', color: '#6b6b75', lineHeight: '20px' }
    const card = { background: '#ffffff', borderRadius: '14px', padding: '14px', marginBottom: '12px' }
    const main = { width: '100%', background: '#e5484d', color: '#ffffff', borderRadius: '12px', fontSize: '16px', marginTop: '10px' }

    return View({ style: { padding: '16px', background: '#f3f3f6', minHeight: '100vh' } }, [
      View({ style: card }, [
        TextInput({ label: 'Rect Studio address', placeholder: '192.168.1.20:8787/abc123', settingsKey: 'studio', subStyle: { fontSize: '16px', padding: '8px 0' } }),
        View({ style: grey }, ['Start Rect Studio on your computer and type the address it shows. Phone and computer need the same Wi-Fi.']),
      ]),
      ...(url ? [View({ style: card }, [
        Link({ source: url }, [View({ style: { ...main, textAlign: 'center', padding: '10px 0', marginTop: '0' } }, ['Upload a video'])]),
        Button({ label: 'Show my clips', style: { ...main, background: '#26262b' }, onClick: () => run({ do: 'list' }) }),
      ])] : []),
      ...(get('status') ? [View({ style: { ...card, fontSize: '15px' } }, [get('status')])] : []),
      ...clips.map((c) => View({ style: card }, [
        View({ style: { fontSize: '16px', fontWeight: '600' } }, [c.title]),
        View({ style: grey }, [c.state !== 'ready' ? 'Converting...' : time(c.len) + ', ' + mb(c.bytes)]),
        ...(c.state === 'ready' ? [Button({ label: 'Send to watch', style: main, onClick: () => run({ do: 'send', id: c.id, title: c.title }) })] : []),
      ])),
    ])
  },
})
