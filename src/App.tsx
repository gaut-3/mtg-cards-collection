import { lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './components/shared/AuthContext'
import { ProtectedRoute } from './components/shared/ProtectedRoute'
import { Layout } from './components/shared/Layout'
import Login from './pages/Login'
import Register from './pages/Register'

const Collection = lazy(() => import('./pages/Collection'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const DeckAnalyzer = lazy(() => import('./pages/Decks'))
const Wishlist = lazy(() => import('./pages/Wishlist'))
const MyDecks = lazy(() => import('./pages/MyDecks'))
const Mosaic = lazy(() => import('./pages/Mosaic'))
const Upload = lazy(() => import('./pages/Upload'))
const Builder = lazy(() => import('./pages/Builder')) // DECK BUILDER — remove to disable
const Settings = lazy(() => import('./pages/Settings'))

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public routes */}
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          {/* Protected routes inside layout */}
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/collection" element={<Collection />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/decks" element={<MyDecks />} />
            <Route path="/deck-analyzer" element={<DeckAnalyzer />} />
            <Route path="/wishlist" element={<Wishlist />} />
            <Route path="/moxfield" element={<Navigate to="/decks" replace />} />
            <Route path="/mosaic" element={<Mosaic />} />
            <Route path="/upload" element={<Upload />} />
            <Route path="/builder" element={<Builder />} /> {/* DECK BUILDER — remove to disable */}
            <Route path="/settings" element={<Settings />} />
          </Route>

          {/* Default redirect */}
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
