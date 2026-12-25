import Gio from 'gi://Gio'
import Soup from 'gi://Soup'

const DEFAULT_TIME_OUT_IN_SECONDS = 10
const DEFAULT_CHROME_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
const RETRY_DELAYS_MS = [1000, 3000, 7000]


const Response = class {
  constructor (message, body) {
    this.message = message
    this.body = body

    if (message) {
      this.headers = message.response_headers
      this.url = message.get_uri().to_string()
      this.status = message.status_code
      this.statusText = Soup.Status.get_phrase(this.status)

      this.ok = (this.status === Soup.Status.OK)
    }
  }

  headers () {
    return this.headers
  }

  blob () {
    return this.body
  }

  text () {
    return this.body
  }

  json () {
    try {
      return JSON.parse(this.text())
    } catch (e) {
      return null
    }
  }
}

const appendHeaders = (message, headers) => {
  const headerNames = Object.keys(headers)
  headerNames.forEach(headerName => message.request_headers.append(headerName, headers[headerName]))
}

const appendCookies = (message, rawCookies) => {
  const cookies = rawCookies.map(rawCookie => Soup.Cookie.parse(rawCookie, null))
  Soup.cookies_to_request(cookies, message)
}

const generateQueryString = params => {
  if (!params) {
    return ''
  }

  // filter items without value & create pair list of paramName=paramValue
  const paramKeyValues = Object.keys(params).filter(paramName => params[paramName]).map(paramName => {
    let paramValue = params[paramName]

    if (typeof paramValue === 'boolean') {
      paramValue = paramValue ? 1 : 0
    }

    return `${paramName}=${paramValue}`
  })

  return `?${paramKeyValues.join('&')}`
}

export const fetch = async ({ url, method = 'GET', headers, queryParameters, customHttpSession, cookies = null, cancellable = null }) => {
  url += generateQueryString(queryParameters)

  const httpSession = customHttpSession || new Soup.Session({ timeout: DEFAULT_TIME_OUT_IN_SECONDS })

  for (let attempt = 0; ; attempt++) {
    const requestMessage = Soup.Message.new(method, url)

    requestMessage.request_headers.append('User-Agent', DEFAULT_CHROME_USER_AGENT)

    if (headers) {
      appendHeaders(requestMessage, headers)
    }

    if (cookies) {
      appendCookies(requestMessage, cookies)
    }

    try {
      const body = await new Promise((resolve, reject) => {
        httpSession.send_and_read_async(requestMessage, null, cancellable, (source, responseMessage) => {
          try {
            const bytes = httpSession.send_and_read_finish(responseMessage)
            resolve(new TextDecoder().decode(bytes.get_data()))
          } catch (e) {
            reject(e)
          }
        })
      })

      return new Response(requestMessage, body)
    } catch (e) {
      if (e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) {
        throw e
      }

      if (attempt < RETRY_DELAYS_MS.length) {
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS_MS[attempt]))
        continue
      }

      console.error(`Could not fetch response after retries ${e}`)
      return new Response(requestMessage, '')
    }
  }
}
