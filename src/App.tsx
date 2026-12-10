import { useEffect } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { CalendarClock, CalendarDays, House, Trophy, Wallet } from 'lucide-react'
import { configured } from './lib/supabase'
import { useStudio } from './lib/studio'
import { Avatar } from './components/ui'
import Login from './pages/Login'
import Home from './pages/Home'
import BadgePage from './pages/Badge'
import Planning from './pages/Planning'
import Bookings from './pages/Bookings'
import Expenses from './pages/Expenses'
import Leaderboard from './pages/Leaderboard'
import ProfilePage from './pages/Profile'
import Admin from './pages/Admin'
import Screen from './pages/Screen'

const NAV = [
  { to: '/', label: 'Accueil', icon: House },
  { to: '/planning', label: 'Planning', icon: CalendarDays },
  { to: '/reservations', label: 'Réservations', icon: CalendarClock },
  { to: '/depenses', label: 'Dépenses', icon: Wallet },
  { to: '/classement', label: 'Classement', icon: Trophy },
]

const PENDING_KEY = 'studio-pending-path'

export default function App() {
  const { session, loading, me, settings } = useStudio()
  const loc = useLocation()
  const nav = useNavigate()

  // Après connexion, on revient là où on voulait aller (ex : /badge?t=… depuis le QR code)
  useEffect(() => {
    if (!session) {
      if (loc.pathname !== '/' || loc.search) sessionStorage.setItem(PENDING_KEY, loc.pathname + loc.search)
    } else {
      const pending = sessionStorage.getItem(PENDING_KEY)
      if (pending) {
        sessionStorage.removeItem(PENDING_KEY)
        nav(pending, { replace: true })
      }
    }
  }, [session, loc.pathname, loc.search, nav])

  if (!configured) return <NotConfigured />
  if (!session) return <Login />
  if (loading || !me)
    return (
      <div className="center-screen">
        <div className="spinner" />
      </div>
    )

  // Compte « écran d'accueil » : uniquement l'écran
  if (me.role === 'kiosk' && loc.pathname !== '/ecran') return <Navigate to="/ecran" replace />
  if (loc.pathname === '/ecran') return <Screen />

  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark">{settings.studio_name.slice(0, 1).toUpperCase()}</span>
          <span>{settings.studio_name}</span>
        </Link>
        <nav className="side-nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}>
              <n.icon size={17} /> {n.label}
            </NavLink>
          ))}
        </nav>
        <Link to="/profil" className="me-link" aria-label="Mon profil">
          <span className="me-name">{me.display_name}</span>
          <Avatar p={me} size={34} />
        </Link>
      </header>
      <main className="content">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/badge" element={<BadgePage />} />
          <Route path="/planning" element={<Planning />} />
          <Route path="/reservations" element={<Bookings />} />
          <Route path="/depenses" element={<Expenses />} />
          <Route path="/classement" element={<Leaderboard />} />
          <Route path="/profil" element={<ProfilePage />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <nav className="bottom-nav">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'}>
            <n.icon size={21} />
            <span>{n.label === 'Réservations' ? 'Résas' : n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

function NotConfigured() {
  return (
    <div className="center-screen">
      <div className="card" style={{ maxWidth: 520 }}>
        <h1>Supabase non configuré</h1>
        <p>
          Renseigne <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_ANON_KEY</code> (fichier <code>.env</code> en local, secrets GitHub pour le
          déploiement), puis relance le build. Voir le README.
        </p>
      </div>
    </div>
  )
}
