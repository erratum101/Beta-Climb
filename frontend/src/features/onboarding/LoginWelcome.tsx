import './loginWelcome.css'

function isRussianLanguage() {
  const tag = (navigator.languages?.[0] || navigator.language || '').toLowerCase()
  return tag.startsWith('ru')
}

export function LoginWelcome() {
  const russian = isRussianLanguage()
  return (
    <div className="login-welcome" lang={russian ? 'ru' : 'en'}>
      <h1 className="login-slogan">
        {russian ? (
          <>
            Лазай лучше
            <br />
            с beta climb
          </>
        ) : (
          <>
            Beta climb,
            <br />
            better climb
          </>
        )}
      </h1>
    </div>
  )
}
