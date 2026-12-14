'use client'

export default function HeroGraphic() {
  return (
    <div style={{ position: 'relative', width: 380, height: 380, animation: 'float 4s ease-in-out infinite' }}>
      <svg width="380" height="380" viewBox="0 0 380 380" fill="none" xmlns="http://www.w3.org/2000/svg">
        {/* Outer orbit ring */}
        <circle cx="190" cy="190" r="150" stroke="rgba(8,3,3,0.08)" strokeWidth="1" strokeDasharray="4 6" />
        <circle cx="190" cy="190" r="100" stroke="rgba(8,3,3,0.06)" strokeWidth="1" />

        {/* Animated orbit path */}
        <circle cx="190" cy="190" r="150" stroke="rgba(232,68,31,0.15)" strokeWidth="1.5"
          strokeDasharray="20 10" style={{ animation: 'spin 12s linear infinite' }} />

        {/* Data flow lines */}
        <line x1="190" y1="40" x2="190" y2="130" stroke="rgba(232,68,31,0.3)" strokeWidth="1" strokeDasharray="4 4" />
        <line x1="80" y1="254" x2="150" y2="214" stroke="rgba(232,68,31,0.3)" strokeWidth="1" strokeDasharray="4 4" />
        <line x1="300" y1="254" x2="230" y2="214" stroke="rgba(232,68,31,0.3)" strokeWidth="1" strokeDasharray="4 4" />

        {/* Central X-Ray cube */}
        <rect x="155" y="155" width="70" height="70" rx="4" fill="var(--red)" opacity="0.95" />
        <rect x="162" y="162" width="56" height="56" rx="2" fill="rgba(255,255,255,0.1)" />
        <text x="190" y="195" textAnchor="middle" fill="white" fontSize="11" fontFamily="DM Mono" fontWeight="500">X-RAY</text>
        <text x="190" y="210" textAnchor="middle" fill="rgba(255,255,255,0.7)" fontSize="9" fontFamily="DM Mono">ENGINE</text>

        {/* Node: Play Store */}
        <circle cx="190" cy="38" r="22" fill="var(--cream-dark, #F2E2C4)" stroke="rgba(8,3,3,0.12)" strokeWidth="1" />
        <text x="190" y="42" textAnchor="middle" fill="var(--charcoal)" fontSize="9" fontFamily="DM Mono">PLAY</text>
        <text x="190" y="53" textAnchor="middle" fill="var(--muted)" fontSize="7" fontFamily="DM Mono">STORE</text>


        {/* Node: Signals */}
        <circle cx="60" cy="265" r="22" fill="rgba(232,68,31,0.1)" stroke="rgba(232,68,31,0.3)" strokeWidth="1" />
        <text x="60" y="269" textAnchor="middle" fill="var(--red)" fontSize="8" fontFamily="DM Mono">SIG</text>
        <text x="60" y="280" textAnchor="middle" fill="var(--red)" fontSize="7" fontFamily="DM Mono">NALS</text>

        {/* Node: AI */}
        <circle cx="320" cy="265" r="22" fill="rgba(232,68,31,0.1)" stroke="rgba(232,68,31,0.3)" strokeWidth="1" />
        <text x="320" y="269" textAnchor="middle" fill="var(--red)" fontSize="9" fontFamily="DM Mono">AI</text>
        <text x="320" y="280" textAnchor="middle" fill="var(--red)" fontSize="7" fontFamily="DM Mono">TAGGING</text>

        {/* Pulse dots on lines */}
        <circle r="3" fill="var(--red)" opacity="0.8">
          <animateMotion dur="2s" repeatCount="indefinite" path="M190,40 L190,130" />
        </circle>
        <circle r="3" fill="var(--red)" opacity="0.8">
          <animateMotion dur="3s" repeatCount="indefinite" path="M300,254 L230,214" />
        </circle>
      </svg>

      <style>{`
        @keyframes float { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-10px) } }
        @keyframes spin { to { transform: rotate(360deg); transform-origin: 190px 190px; } }
      `}</style>
    </div>
  )
}
