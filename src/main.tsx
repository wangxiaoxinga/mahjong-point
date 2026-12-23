import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import PracticePage from './PracticePage'
import DiscardPage from './DiscardPage'
import './index.css'

function Root() {
  const [route, setRoute] = React.useState(window.location.hash);
  React.useEffect(() => {
    const onChange = () => setRoute(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  if (route === '#/practice') return <PracticePage />;
  if (route === '#/discard' || route === '#/discard/free' || route === '#/discard/saved') {
    return <DiscardPage mode={route === '#/discard/free' ? 'free' : route === '#/discard/saved' ? 'saved' : 'quiz'} />;
  }
  return <App />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
)
