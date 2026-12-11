import { createApp } from 'vue'
import App from '@/App.vue'
import { router } from '@/router'
import { applyTheme } from '@/stores/theme'
import '@/assets/styles.css'

applyTheme()
createApp(App).use(router).mount('#app')
