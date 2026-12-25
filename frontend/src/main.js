import { createApp } from 'vue'
import App from '@/App.vue'
import { router } from '@/router'
import { applyTheme } from '@/stores/theme'
import '@/assets/styles.css'
import { vReveal } from '@/composables/reveal.js'

applyTheme()
createApp(App).use(router).directive('reveal', vReveal).mount('#app')
