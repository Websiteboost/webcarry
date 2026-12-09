import { SuportumChat } from 'suportum-chat'

// La API key del proyecto viene del entorno (PUBLIC_SUPORTUM_API_KEY).
// Si está vacía, el widget muestra el asistente de configuración inicial.
const API_KEY = import.meta.env.PUBLIC_SUPORTUM_API_KEY ?? ''

export default function SupportWidget() {
  return (
    <SuportumChat
      apiUrl="https://chat.azanolabs.com"
      apiKey={API_KEY}
      locale="en"
      onSetupComplete={(newKey) => {
        // Copia esta key a PUBLIC_SUPORTUM_API_KEY en .env (y en Vercel)
        console.info('[Suportum] Nueva API key:', newKey)
      }}
    />
  )
}
