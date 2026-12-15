import { Route, Routes } from 'react-router'
import { AuthProvider } from './auth/AuthContext'
import { GuestOnly, ProtectedLayout } from './components/Layout'
import { HomePage } from './pages/HomePage'
import { LoginPage } from './pages/LoginPage'
import { ProfilePage } from './pages/ProfilePage'
import { RegisterPage } from './pages/RegisterPage'
import { SearchPage } from './pages/SearchPage'
import { ThemeProvider } from './theme/ThemeProvider'

/** Routes + theme + auth. The router itself is provided by main.tsx (BrowserRouter) or by tests (MemoryRouter). */
function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
          <Route path="/register" element={<GuestOnly><RegisterPage /></GuestOnly>} />
          <Route element={<ProtectedLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/u/:username" element={<ProfilePage />} />
          </Route>
          <Route path="*" element={<GuestOnly><LoginPage /></GuestOnly>} />
        </Routes>
      </AuthProvider>
    </ThemeProvider>
  )
}

export default App
