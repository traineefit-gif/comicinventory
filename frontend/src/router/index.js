import { createRouter, createWebHashHistory } from 'vue-router'

export const routes = [
  { path: '/', component: () => import('@/views/Dashboard.vue') },
  { path: '/books', component: () => import('@/views/Collection.vue'), props: { kind: 'books' } },
  { path: '/book-series', component: () => import('@/views/BookSeries.vue') },
  { path: '/books/prices', component: () => import('@/views/BookPrices.vue') },
  { path: '/cards', component: () => import('@/views/Collection.vue'), props: { kind: 'cards' } },
  { path: '/cards/prices', component: () => import('@/views/CardPrices.vue') },
  { path: '/books/receive', component: () => import('@/views/Receive.vue') },
  { path: '/books/issue', component: () => import('@/views/Issue.vue') },
  { path: '/cards/receive', component: () => import('@/views/CardReceive.vue') },
  { path: '/cards/issue', component: () => import('@/views/CardIssue.vue') },
  { path: '/locations', component: () => import('@/views/Locations.vue') },
  { path: '/shelving', component: () => import('@/views/Shelving.vue') },
  { path: '/stock-count', component: () => import('@/views/StockCount.vue') },
  { path: '/movements', component: () => import('@/views/Movements.vue') },
  { path: '/reports', component: () => import('@/views/Reports.vue') },
  { path: '/shopee', component: () => import('@/views/ShopeeOrders.vue') },
  { path: '/shopee/stock-cut', redirect: '/shopee' }, // the stock cut now lives in the order rows
  { path: '/shopee/report', component: () => import('@/views/ShopeeReport.vue') },
  { path: '/sales', component: () => import('@/views/SalesReport.vue') },
  { path: '/sales/shopee', component: () => import('@/views/SalesCompare.vue') },
  { path: '/deletions', component: () => import('@/views/Deletions.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

// hash history keeps the same URLs as before (#/books, #/series ...)
export const router = createRouter({ history: createWebHashHistory(), routes, scrollBehavior: () => ({ top: 0 }) })
