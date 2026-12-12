import { registerOffline, downloads } from './offline'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { Login } from './Login'
import { hosted, localFetch } from './paths'
import { useDirectorAccess } from './components/Songs'
import './index.css'

const root = ReactDOM.createRoot(document.getElementById('root')!)
async function start() {
  if (hosted) {
    try {
      const { role } = await (await localFetch('/api/access')).json()
      if (!role) return root.render(<Login />)
      if (role === 'director') useDirectorAccess()
    } catch {
      if (!(await downloads()).length) return root.render(<Login />)
    }
  }
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  )
  if (!document.getElementById('choir-edition')) registerOffline()
}
void start()
