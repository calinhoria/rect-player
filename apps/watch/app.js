import { BaseApp } from '@zeppos/zml/base-app'
import { releaseAudio } from './lib/audio'

App(BaseApp({
  globalData: { clip: null },
  onCreate() {},
  onDestroy() { releaseAudio() }, // the watch has one media session: unreleased, sound is gone until a restart
}))
