import { Link } from '../router';

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link to="/" className="brand" aria-label="钱路透镜 WhoProfits，回到首页">
          <span className="brand__lens" aria-hidden="true" />
          <span className="brand__text">
            <strong>钱路透镜</strong>
            <span>WhoProfits</span>
          </span>
        </Link>
        <nav className="site-nav" aria-label="主导航">
          <Link to="/">首页</Link>
          <Link to="/workspace">工作台</Link>
          <Link to="/report">材料回看</Link>
        </nav>
      </div>
    </header>
  );
}
