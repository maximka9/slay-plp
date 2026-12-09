import Link from 'next/link';

export function SiteHeader() {
  return <header className="site-header"><div className="shell header-inner">
    <Link className="brand" href="/" aria-label="SLAY PLP AWARDS — на главную">
      <span className="brand-symbol" aria-hidden="true">PLP</span>
      <span className="brand-copy">SLAY PLP<small>AWARDS · 2026</small></span>
    </Link>
    <nav aria-label="Основная навигация"><Link className="header-link" href="/results">Результаты</Link></nav>
  </div></header>;
}
