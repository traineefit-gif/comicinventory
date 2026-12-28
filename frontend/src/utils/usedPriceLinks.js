// Search pages of used-book shops, opened in a new tab so a person can look at the prices.
// The app does not read these sites itself (their terms do not allow automated collection); it only builds the links.
// BOOKOFF finds a book by its ISBN; Mercari listings rarely carry one, so it gets the Japanese title and volume.
const enc = encodeURIComponent

export function usedPriceLinks(book) {
  const isbn = String(book?.isbn ?? '').replace(/[^0-9X]/gi, '')
  // shop tags such as 【修復】 at the front are not part of the title
  const title = String(book?.series_jp || book?.title_jp || '').replace(/^\s*(?:[【\[［(（][^】\]］)）]*[】\]］)）]\s*)+/, '').trim()
  const words = title ? (title + (book?.volume_label ? ' ' + book.volume_label : '')) : isbn
  const links = []
  if (isbn) {
    links.push({ site: 'BOOKOFF', href: 'https://shopping.bookoff.co.jp/search/keyword/' + enc(isbn) })
    links.push({ site: '駿河屋', href: 'https://www.suruga-ya.jp/search?category=&search_word=' + enc(isbn) })
  }
  if (words) links.push({ site: 'メルカリ', href: 'https://jp.mercari.com/search?keyword=' + enc(words) })
  if (isbn) links.push({ site: 'Amazon', href: 'https://www.amazon.co.jp/s?k=' + enc(isbn) + '&i=stripbooks' })
  return links
}
