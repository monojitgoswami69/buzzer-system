import { useState, useEffect, useRef } from 'react'
import './App.css'

const warriors = [
  'Ashwatthama',
  'Karna',
  'Arjuna',
  'Bhishma',
  'Drona',
  'Yudhishthira',
  'Bhima',
  'Nakula',
  'Sahadeva',
  'Abhimanyu',
  'Ghatotkacha',
  'Duryodhana',
  'Dushasana',
  'Shikhandi',
  'Satyaki',
  'Drupada',
  'Virata',
  'Kripa',
  'Jayadratha',
  'Shalya',
]

const timelineData = [
  { rank: 1, name: 'Ashwatthama', time: 100, isYou: true },
  { rank: 2, name: 'Karna', time: 115, isYou: false },
  { rank: 3, name: 'Arjuna', time: 130, isYou: false },
  { rank: 4, name: 'Bhishma', time: 145, isYou: false },
  { rank: 5, name: 'Drona', time: 160, isYou: false },
  { rank: 6, name: 'Yudhishthira', time: 175, isYou: false },
  { rank: 7, name: 'Bhima', time: 190, isYou: false },
  { rank: 8, name: 'Nakula', time: 205, isYou: false },
  { rank: 9, name: 'Sahadeva', time: 220, isYou: false },
  { rank: 10, name: 'Abhimanyu', time: 235, isYou: false },
  { rank: 11, name: 'Ghatotkacha', time: 250, isYou: false },
  { rank: 12, name: 'Duryodhana', time: 265, isYou: false },
  { rank: 13, name: 'Dushasana', time: 280, isYou: false },
  { rank: 14, name: 'Shikhandi', time: 295, isYou: false },
  { rank: 15, name: 'Satyaki', time: 310, isYou: false },
  { rank: 16, name: 'Drupada', time: 325, isYou: false },
  { rank: 17, name: 'Virata', time: 340, isYou: false },
  { rank: 18, name: 'Kripa', time: 355, isYou: false },
  { rank: 19, name: 'Jayadratha', time: 370, isYou: false },
  { rank: 20, name: 'Shalya', time: 385, isYou: false },
]

function App() {
  const [buzzerDisabled, setBuzzerDisabled] = useState(false)
  const [isAnimating, setIsAnimating] = useState(false)
  const [isEnabling] = useState(false)
  const [teamName, setTeamName] = useState('')
  const [isJoined, setIsJoined] = useState(false)
  const [hasBuzzed, setHasBuzzed] = useState(false)
  const teamNameRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (isJoined && teamNameRef.current) {
      const el = teamNameRef.current;
      el.style.fontSize = '4.5rem';
      
      let size = 4.5;
      while (size > 1.0) {
        // Shrink if the text width exceeds the container width
        if (el.scrollWidth > el.clientWidth) {
          size -= 0.1;
          el.style.fontSize = `${size}rem`;
        } else {
          break; // Fits perfectly in the single line horizontally!
        }
      }
    }
  }, [teamName, isJoined]);

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (teamName.trim().length > 0) {
      setIsJoined(true);
    }
  }

  const handleBuzzerClick = () => {
    if (!buzzerDisabled && !isAnimating && !isEnabling) {
      setHasBuzzed(true);
      setIsAnimating(true);
      setBuzzerDisabled(true);
      setTimeout(() => setIsAnimating(false), 2000);
    }
  };


  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault(); // Prevent page scroll
        handleBuzzerClick();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [buzzerDisabled, isAnimating, isEnabling]);

  // Create some static particles for the glow effect
  const particles = Array.from({ length: 30 }).map((_, i) => {
    const angle = Math.random() * Math.PI * 2;
    const distance = 50 + Math.random() * 100;
    const size = Math.random() * 4 + 2;
    const duration = 2 + Math.random() * 3;
    const delay = Math.random() * 2;
    
    return {
      id: i,
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance,
      size,
      duration,
      delay
    };
  });

  return (
    <>
      <svg style={{ width: 0, height: 0, position: 'absolute', zIndex: -1 }}>
        <defs>
          <filter id="charred-edge" x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.015" numOctaves={5} result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="35" xChannelSelector="R" yChannelSelector="G" result="displaced" />
          </filter>
        </defs>
      </svg>

      <div id="backdrop-container">
        {/* Left Column: Connected Teams */}
        <div id="left-col" className="column">
          <h2 className="panel-title">CONNECTED WARRIORS</h2>
          <div className="panel-subtitle">
            <span id="active-count">04</span> ACTIVE
          </div>
          <ul id="warriors-list" className="warriors-list">
            {warriors.map((warrior, index) => (
              <li key={warrior} className={`warrior-item${index === 0 ? ' is-you' : ''}`}>
                <span>{warrior}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Middle Column: Buzzer */}
        <div id="middle-col" className="column">
          {!isJoined ? (
            <>
              <div className="connection-status connected" aria-label="Connection state">
                CONNECTED
              </div>
              <div className="login-container">
                <h2>ENTER THE MAHAYUDH</h2>
                <form onSubmit={handleJoin}>
                <input 
                  type="text" 
                  value={teamName} 
                  onChange={(e) => {
                    let val = e.target.value.toUpperCase();
                    if (val.length > 50) {
                      val = val.slice(-50);
                    }
                    setTeamName(val);
                  }}
                  placeholder="YOUR WARRIOR NAME..." 
                  required
                  autoFocus
                />
                <button type="submit" className="join-button">JOIN THE BATTLEFIELD</button>
              </form>
            </div>
            </>
          ) : (
            <>
              <div className="player-identity" ref={teamNameRef}>{teamName}</div>
              <div className={`buzzer-status-text ${!buzzerDisabled || isEnabling ? 'active-status' : ''}`}>
                {hasBuzzed ? 'STRIKE SUCCESSFUL' : (!buzzerDisabled || isEnabling ? 'STRIKE NOW' : 'WAITING FOR BATTLE...')}
              </div>
              <div className="buzzer-area">
                {(!buzzerDisabled || isAnimating || isEnabling) && (
                  <div className={`particle-system ${isAnimating ? 'exploding' : ''} ${isEnabling ? 'enabling' : ''}`}>
                    {particles.map((p) => (
                      <div
                        key={p.id}
                        className="particle"
                        style={{
                          '--tx': `${p.x}px`,
                          '--ty': `${p.y}px`,
                          width: p.size,
                          height: p.size,
                          animationDuration: `${p.duration}s`,
                          animationDelay: `${p.delay}s`,
                        } as React.CSSProperties}
                      />
                    ))}
                    <div className="core-glow" />
                    <div className="ambient-glow" />
                    <div className="energy-ring" />
                  </div>
                )}
                
                <button 
                  id="buzzer-button" 
                  className={`${isAnimating ? 'clicked-animate' : ''} ${isEnabling ? 'enable-animate' : ''}`}
                  aria-label="Buzz in" 
                  disabled={buzzerDisabled && !isAnimating && !isEnabling}
                  onClick={handleBuzzerClick}
                >
                  <img src="/buzzer.png" alt="Buzzer" />
                </button>
              </div>
              <div className="helper-text">
                Click the shield or press Space to strike
              </div>
            </>
          )}
        </div>

        {/* Right Column: Buzz Timeline */}
        <div id="right-col" className="column">
          <h2 className="panel-title">BATTLE TIMELINE</h2>
          <ul id="timeline-list" className="timeline-list">
            {timelineData.map((item) => (
              <li key={item.rank} className={`timeline-item${item.isYou ? ' is-you' : ''}`}>
                <span className="rank-container">
                  <span className="rank">#{item.rank}</span>
                  <span className="team-name">{item.name}</span>
                </span>
                <span className="reaction-time">
                  <span className="time-num">+{item.time}</span>
                  <span className="time-unit">ms</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  )
}

export default App
