import { SiteHeader } from './components/SiteHeader';
import { HomePage } from './pages/HomePage';
import { ReportPage } from './pages/ReportPage';
import { WorkspacePage } from './pages/WorkspacePage';
import { Link, RouterProvider, useRouter } from './router';
import { CaseProvider } from './state/CaseContext';

function NotFoundPage() {
  return (
    <div className="report">
      <header className="page-head">
        <p className="eyebrow">404</p>
        <h1>页面不存在</h1>
        <p className="lead">你访问的地址不在当前的三个页面里。</p>
      </header>
      <div className="report__actions">
        <Link to="/" className="btn btn--primary">
          回首页
        </Link>
        <Link to="/workspace" className="btn btn--ghost">
          去工作台
        </Link>
      </div>
    </div>
  );
}

function RouteView() {
  const { path } = useRouter();

  if (path === '/') return <HomePage />;
  if (path === '/workspace') return <WorkspacePage />;
  if (path === '/report') return <ReportPage />;
  return <NotFoundPage />;
}

function Shell() {
  const { path } = useRouter();
  return (
    <>
      <a className="skip-link" href="#main">
        跳到主要内容
      </a>
      <SiteHeader />
      <main id="main" className="page">
        <div className="route-view" key={path}>
          <RouteView />
        </div>
      </main>
      <footer className="site-footer">
        <span>钱路透镜 WhoProfits · 看清一笔钱的去向</span>
        <span>OCR 在浏览器内完成；主动确认后，确认稿文字经同源服务端转交给配置的模型服务</span>
      </footer>
    </>
  );
}

export default function App() {
  return (
    <RouterProvider>
      <CaseProvider>
        <Shell />
      </CaseProvider>
    </RouterProvider>
  );
}
