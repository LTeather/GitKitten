// Sample images for the browser sandbox. Binary files are kept in the simulated
// trees as data URLs; see `isBinaryContent` in ./diff.

/** The app badge before and after a night-time redesign: new size, colours and light. */
export const badgePng =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAAChklEQVR42u3d2U4bQRCF4XoOwGxmx3jfMMGYhD0Rj5JXzSNVBJIJIk6wu6urqqfPSP8dkmfOZ5m+G6LAq7bWZPQnSnlhYCOUzfUWo/gwfm4IGMwQYWujzShdGN8rAoYxRtiudRjphfE9IWAMAJQNsLPZZaQfADwAYAhjhN2tHiO7AAAAH/Gvn5+WBKC+3efSW2b8edKfTRg+LABUBWBvZ8AlFjP+PIn7IIxviwAAa4D93SGXliRA7L0AAAAAAIAlwEF9xKUlCRB7LwAAQOEAh3tjLjGJ8SXuo1iAWASpewCANcDR/jmX3irDS382AFZASPG5ADCOjg8mjOwCAAAKBzg5vGBkFwAAAAAMYQlwevSFPTaZPn/a+2uZv/f4nAAAQOEAjeNL9tYyY4YAvOTtWbMGCAkAhuN7RKCzkyl7SgPA0/MCAAC643tDoObpFXtJE8DLM2cNEHIMBYDgtz8GwAsCtRoz9pAFgIfnBgAAZsH/SGMBPCAAwBqgfXbN1mkePz9m/exU8vgeEABgDdBpfmXLPABYPj+VPr41AgCsAbqtb2xV7GgSx9B5VhtQruNLA1ghAMAaoNe+Ye2kfrelAV7S3gIAACgcoN+5Zc08HT3/leYeAAAAADC+IQINunesVU4AWpsAoBSAFCOlOIZqI9Cwd88a5QigsQsASgBI9TudGkAD4fU9MqP+A6csZ4CUu7y9RQkAFQbI6eipjfAGMB48cqqqAJBqGwB4AUiFUIXxUyH89T7h8+ETS1clAOltFr5VG+PrIPz3vfI5AWgcQ6UBaJkLAGkAaJVrMvrOwSn9JGgDvBa4CYVcAJABoNgLAGEAlPK6GP/gRWmeSkwAps8Lnzt0x98SFZzw2mBNSwAAAABJRU5ErkJggg==';
export const nightBadgePng =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAABgCAYAAADVenpJAAACpElEQVR42u3YR3LcQAxAUext5TA5Z8k5bLzwEXwkX84X8U3gmoWqXHIQRTbZDeCj6u+04ABPgRKpOScvekrlJG0OCw6K4vRlX8l+HJ+U41M1BGcnAyW/cXxSjk9/Ijg/HSrFieOTAgAAAACAiFycjZTiBQAAcPzwCC7Px1pS33/+eLLSntlyYu34IHAI4DmHB0JiAFcXE81dEwAlPL/lxPLxQWAcQIrjg6AhgOvLqeYqJYCcn8NyAAAAAEIDuLmaaa5SAsj5OSwHAAAAAAAAiAvg9nquuUoJIOfnsJzkfgCOHxxAUwQcsSGA3s1Cc9cEQAnPbzkp6WE4fHAAVRFwuIQA+rdLpbgBAAAsITSAQW+lFDcAAIAlhAYw7K+V4gYAALAEAFBcAKPBRj325eu3J/v938tVvt7jngAAAACEBjAebtVbVY5ZB8Axb7sKDaBOAAh8fI8IZDLaqae6AOBpXwAAAMePjECm4716qUsAXnYWGkCd10AAOPrubwLACwKZTQ7qoRwAPOwNAACIefwUADwgAEB0APPpnVqvy9e/x1nfnXD82AgAEB3AYnavlisBgOX9CcePjQAA0QEs56/Uak2PluI18CGrO5Sox08NwCoCAEQHsFq8Vmul+r2dGsAxa7sEAAAAEBrAevlGLVXSq9+/srRPAAAAAADg+GERyGb1Vq1kCYCVnQIAAHGP38ZroDUEsl2/UwtZBGBhrwAAQMzjdwHAAgI5zm7zXkvOMoCS9yoPAwAAhDt+lxUPYL/9oKXmAUCpuwUAAKRoBB6OXyoCeTyH3UctLU8AStut/G04fgwE8r+JBKCL18DSAEiVAYBPAPKcudt/0lx19SO5awDHcu1U6gwAfACQpgMAmwCkzbk/fNY26vKv8hwAjrWxt7p3/AXcUPTHdvyzBgAAAABJRU5ErkJggg==';

/** The airport map, as text: a second terminal widens it and moves the tower. */
export const airportMap = (
  terminals = 1,
) => `<svg xmlns="http://www.w3.org/2000/svg" width="${terminals > 1 ? 360 : 320}" height="200" viewBox="0 0 ${terminals > 1 ? 360 : 320} 200">
  <rect width="100%" height="100%" fill="#1d1a2e"/>
  <rect x="20" y="150" width="${terminals > 1 ? 320 : 280}" height="18" rx="3" fill="#3a3e4e"/>
  <rect x="40" y="40" width="110" height="60" rx="6" fill="#ad98ff"/>
  <text x="95" y="76" font-family="sans-serif" font-size="14" text-anchor="middle" fill="#1d1a2e">Terminal 1</text>${
    terminals > 1
      ? `
  <rect x="190" y="40" width="110" height="60" rx="6" fill="#7ee0c3"/>
  <text x="245" y="76" font-family="sans-serif" font-size="14" text-anchor="middle" fill="#1d1a2e">Terminal 2</text>`
      : ''
  }
  <circle cx="${terminals > 1 ? 330 : 250}" cy="${terminals > 1 ? 120 : 70}" r="12" fill="#ffcf6e"/>
</svg>
`;
