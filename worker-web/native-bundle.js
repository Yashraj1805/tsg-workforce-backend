(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res, err) => function __init() {
    if (err) throw err[0];
    try {
      return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
    } catch (e) {
      throw err = [e], e;
    }
  };
  var __commonJS = (cb, mod) => function __require() {
    try {
      return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
    } catch (e) {
      throw mod = 0, e;
    }
  };
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // node_modules/@capacitor/core/dist/index.js
  var createCapacitorPlatforms, initPlatforms, CapacitorPlatforms, addPlatform, setPlatform, ExceptionCode, CapacitorException, getPlatformId, createCapacitor, initCapacitorGlobal, Capacitor, registerPlugin, Plugins, WebPlugin, encode, decode, CapacitorCookiesPluginWeb, CapacitorCookies, readBlobAsBase64, normalizeHttpHeaders, buildUrlParams, buildRequestInit, CapacitorHttpPluginWeb, CapacitorHttp;
  var init_dist = __esm({
    "node_modules/@capacitor/core/dist/index.js"() {
      createCapacitorPlatforms = (win) => {
        const defaultPlatformMap = /* @__PURE__ */ new Map();
        defaultPlatformMap.set("web", { name: "web" });
        const capPlatforms = win.CapacitorPlatforms || {
          currentPlatform: { name: "web" },
          platforms: defaultPlatformMap
        };
        const addPlatform2 = (name, platform) => {
          capPlatforms.platforms.set(name, platform);
        };
        const setPlatform2 = (name) => {
          if (capPlatforms.platforms.has(name)) {
            capPlatforms.currentPlatform = capPlatforms.platforms.get(name);
          }
        };
        capPlatforms.addPlatform = addPlatform2;
        capPlatforms.setPlatform = setPlatform2;
        return capPlatforms;
      };
      initPlatforms = (win) => win.CapacitorPlatforms = createCapacitorPlatforms(win);
      CapacitorPlatforms = /* @__PURE__ */ initPlatforms(typeof globalThis !== "undefined" ? globalThis : typeof self !== "undefined" ? self : typeof window !== "undefined" ? window : typeof global !== "undefined" ? global : {});
      addPlatform = CapacitorPlatforms.addPlatform;
      setPlatform = CapacitorPlatforms.setPlatform;
      (function(ExceptionCode2) {
        ExceptionCode2["Unimplemented"] = "UNIMPLEMENTED";
        ExceptionCode2["Unavailable"] = "UNAVAILABLE";
      })(ExceptionCode || (ExceptionCode = {}));
      CapacitorException = class extends Error {
        constructor(message, code, data) {
          super(message);
          this.message = message;
          this.code = code;
          this.data = data;
        }
      };
      getPlatformId = (win) => {
        var _a, _b;
        if (win === null || win === void 0 ? void 0 : win.androidBridge) {
          return "android";
        } else if ((_b = (_a = win === null || win === void 0 ? void 0 : win.webkit) === null || _a === void 0 ? void 0 : _a.messageHandlers) === null || _b === void 0 ? void 0 : _b.bridge) {
          return "ios";
        } else {
          return "web";
        }
      };
      createCapacitor = (win) => {
        var _a, _b, _c, _d, _e;
        const capCustomPlatform = win.CapacitorCustomPlatform || null;
        const cap = win.Capacitor || {};
        const Plugins2 = cap.Plugins = cap.Plugins || {};
        const capPlatforms = win.CapacitorPlatforms;
        const defaultGetPlatform = () => {
          return capCustomPlatform !== null ? capCustomPlatform.name : getPlatformId(win);
        };
        const getPlatform = ((_a = capPlatforms === null || capPlatforms === void 0 ? void 0 : capPlatforms.currentPlatform) === null || _a === void 0 ? void 0 : _a.getPlatform) || defaultGetPlatform;
        const defaultIsNativePlatform = () => getPlatform() !== "web";
        const isNativePlatform = ((_b = capPlatforms === null || capPlatforms === void 0 ? void 0 : capPlatforms.currentPlatform) === null || _b === void 0 ? void 0 : _b.isNativePlatform) || defaultIsNativePlatform;
        const defaultIsPluginAvailable = (pluginName) => {
          const plugin = registeredPlugins.get(pluginName);
          if (plugin === null || plugin === void 0 ? void 0 : plugin.platforms.has(getPlatform())) {
            return true;
          }
          if (getPluginHeader(pluginName)) {
            return true;
          }
          return false;
        };
        const isPluginAvailable = ((_c = capPlatforms === null || capPlatforms === void 0 ? void 0 : capPlatforms.currentPlatform) === null || _c === void 0 ? void 0 : _c.isPluginAvailable) || defaultIsPluginAvailable;
        const defaultGetPluginHeader = (pluginName) => {
          var _a2;
          return (_a2 = cap.PluginHeaders) === null || _a2 === void 0 ? void 0 : _a2.find((h) => h.name === pluginName);
        };
        const getPluginHeader = ((_d = capPlatforms === null || capPlatforms === void 0 ? void 0 : capPlatforms.currentPlatform) === null || _d === void 0 ? void 0 : _d.getPluginHeader) || defaultGetPluginHeader;
        const handleError = (err) => win.console.error(err);
        const pluginMethodNoop = (_target, prop, pluginName) => {
          return Promise.reject(`${pluginName} does not have an implementation of "${prop}".`);
        };
        const registeredPlugins = /* @__PURE__ */ new Map();
        const defaultRegisterPlugin = (pluginName, jsImplementations = {}) => {
          const registeredPlugin = registeredPlugins.get(pluginName);
          if (registeredPlugin) {
            console.warn(`Capacitor plugin "${pluginName}" already registered. Cannot register plugins twice.`);
            return registeredPlugin.proxy;
          }
          const platform = getPlatform();
          const pluginHeader = getPluginHeader(pluginName);
          let jsImplementation;
          const loadPluginImplementation = async () => {
            if (!jsImplementation && platform in jsImplementations) {
              jsImplementation = typeof jsImplementations[platform] === "function" ? jsImplementation = await jsImplementations[platform]() : jsImplementation = jsImplementations[platform];
            } else if (capCustomPlatform !== null && !jsImplementation && "web" in jsImplementations) {
              jsImplementation = typeof jsImplementations["web"] === "function" ? jsImplementation = await jsImplementations["web"]() : jsImplementation = jsImplementations["web"];
            }
            return jsImplementation;
          };
          const createPluginMethod = (impl, prop) => {
            var _a2, _b2;
            if (pluginHeader) {
              const methodHeader = pluginHeader === null || pluginHeader === void 0 ? void 0 : pluginHeader.methods.find((m) => prop === m.name);
              if (methodHeader) {
                if (methodHeader.rtype === "promise") {
                  return (options) => cap.nativePromise(pluginName, prop.toString(), options);
                } else {
                  return (options, callback) => cap.nativeCallback(pluginName, prop.toString(), options, callback);
                }
              } else if (impl) {
                return (_a2 = impl[prop]) === null || _a2 === void 0 ? void 0 : _a2.bind(impl);
              }
            } else if (impl) {
              return (_b2 = impl[prop]) === null || _b2 === void 0 ? void 0 : _b2.bind(impl);
            } else {
              throw new CapacitorException(`"${pluginName}" plugin is not implemented on ${platform}`, ExceptionCode.Unimplemented);
            }
          };
          const createPluginMethodWrapper = (prop) => {
            let remove;
            const wrapper = (...args) => {
              const p = loadPluginImplementation().then((impl) => {
                const fn = createPluginMethod(impl, prop);
                if (fn) {
                  const p2 = fn(...args);
                  remove = p2 === null || p2 === void 0 ? void 0 : p2.remove;
                  return p2;
                } else {
                  throw new CapacitorException(`"${pluginName}.${prop}()" is not implemented on ${platform}`, ExceptionCode.Unimplemented);
                }
              });
              if (prop === "addListener") {
                p.remove = async () => remove();
              }
              return p;
            };
            wrapper.toString = () => `${prop.toString()}() { [capacitor code] }`;
            Object.defineProperty(wrapper, "name", {
              value: prop,
              writable: false,
              configurable: false
            });
            return wrapper;
          };
          const addListener = createPluginMethodWrapper("addListener");
          const removeListener = createPluginMethodWrapper("removeListener");
          const addListenerNative = (eventName, callback) => {
            const call = addListener({ eventName }, callback);
            const remove = async () => {
              const callbackId = await call;
              removeListener({
                eventName,
                callbackId
              }, callback);
            };
            const p = new Promise((resolve) => call.then(() => resolve({ remove })));
            p.remove = async () => {
              console.warn(`Using addListener() without 'await' is deprecated.`);
              await remove();
            };
            return p;
          };
          const proxy = new Proxy({}, {
            get(_, prop) {
              switch (prop) {
                // https://github.com/facebook/react/issues/20030
                case "$$typeof":
                  return void 0;
                case "toJSON":
                  return () => ({});
                case "addListener":
                  return pluginHeader ? addListenerNative : addListener;
                case "removeListener":
                  return removeListener;
                default:
                  return createPluginMethodWrapper(prop);
              }
            }
          });
          Plugins2[pluginName] = proxy;
          registeredPlugins.set(pluginName, {
            name: pluginName,
            proxy,
            platforms: /* @__PURE__ */ new Set([
              ...Object.keys(jsImplementations),
              ...pluginHeader ? [platform] : []
            ])
          });
          return proxy;
        };
        const registerPlugin2 = ((_e = capPlatforms === null || capPlatforms === void 0 ? void 0 : capPlatforms.currentPlatform) === null || _e === void 0 ? void 0 : _e.registerPlugin) || defaultRegisterPlugin;
        if (!cap.convertFileSrc) {
          cap.convertFileSrc = (filePath) => filePath;
        }
        cap.getPlatform = getPlatform;
        cap.handleError = handleError;
        cap.isNativePlatform = isNativePlatform;
        cap.isPluginAvailable = isPluginAvailable;
        cap.pluginMethodNoop = pluginMethodNoop;
        cap.registerPlugin = registerPlugin2;
        cap.Exception = CapacitorException;
        cap.DEBUG = !!cap.DEBUG;
        cap.isLoggingEnabled = !!cap.isLoggingEnabled;
        cap.platform = cap.getPlatform();
        cap.isNative = cap.isNativePlatform();
        return cap;
      };
      initCapacitorGlobal = (win) => win.Capacitor = createCapacitor(win);
      Capacitor = /* @__PURE__ */ initCapacitorGlobal(typeof globalThis !== "undefined" ? globalThis : typeof self !== "undefined" ? self : typeof window !== "undefined" ? window : typeof global !== "undefined" ? global : {});
      registerPlugin = Capacitor.registerPlugin;
      Plugins = Capacitor.Plugins;
      WebPlugin = class {
        constructor(config) {
          this.listeners = {};
          this.retainedEventArguments = {};
          this.windowListeners = {};
          if (config) {
            console.warn(`Capacitor WebPlugin "${config.name}" config object was deprecated in v3 and will be removed in v4.`);
            this.config = config;
          }
        }
        addListener(eventName, listenerFunc) {
          let firstListener = false;
          const listeners = this.listeners[eventName];
          if (!listeners) {
            this.listeners[eventName] = [];
            firstListener = true;
          }
          this.listeners[eventName].push(listenerFunc);
          const windowListener = this.windowListeners[eventName];
          if (windowListener && !windowListener.registered) {
            this.addWindowListener(windowListener);
          }
          if (firstListener) {
            this.sendRetainedArgumentsForEvent(eventName);
          }
          const remove = async () => this.removeListener(eventName, listenerFunc);
          const p = Promise.resolve({ remove });
          return p;
        }
        async removeAllListeners() {
          this.listeners = {};
          for (const listener in this.windowListeners) {
            this.removeWindowListener(this.windowListeners[listener]);
          }
          this.windowListeners = {};
        }
        notifyListeners(eventName, data, retainUntilConsumed) {
          const listeners = this.listeners[eventName];
          if (!listeners) {
            if (retainUntilConsumed) {
              let args = this.retainedEventArguments[eventName];
              if (!args) {
                args = [];
              }
              args.push(data);
              this.retainedEventArguments[eventName] = args;
            }
            return;
          }
          listeners.forEach((listener) => listener(data));
        }
        hasListeners(eventName) {
          return !!this.listeners[eventName].length;
        }
        registerWindowListener(windowEventName, pluginEventName) {
          this.windowListeners[pluginEventName] = {
            registered: false,
            windowEventName,
            pluginEventName,
            handler: (event) => {
              this.notifyListeners(pluginEventName, event);
            }
          };
        }
        unimplemented(msg = "not implemented") {
          return new Capacitor.Exception(msg, ExceptionCode.Unimplemented);
        }
        unavailable(msg = "not available") {
          return new Capacitor.Exception(msg, ExceptionCode.Unavailable);
        }
        async removeListener(eventName, listenerFunc) {
          const listeners = this.listeners[eventName];
          if (!listeners) {
            return;
          }
          const index = listeners.indexOf(listenerFunc);
          this.listeners[eventName].splice(index, 1);
          if (!this.listeners[eventName].length) {
            this.removeWindowListener(this.windowListeners[eventName]);
          }
        }
        addWindowListener(handle) {
          window.addEventListener(handle.windowEventName, handle.handler);
          handle.registered = true;
        }
        removeWindowListener(handle) {
          if (!handle) {
            return;
          }
          window.removeEventListener(handle.windowEventName, handle.handler);
          handle.registered = false;
        }
        sendRetainedArgumentsForEvent(eventName) {
          const args = this.retainedEventArguments[eventName];
          if (!args) {
            return;
          }
          delete this.retainedEventArguments[eventName];
          args.forEach((arg) => {
            this.notifyListeners(eventName, arg);
          });
        }
      };
      encode = (str) => encodeURIComponent(str).replace(/%(2[346B]|5E|60|7C)/g, decodeURIComponent).replace(/[()]/g, escape);
      decode = (str) => str.replace(/(%[\dA-F]{2})+/gi, decodeURIComponent);
      CapacitorCookiesPluginWeb = class extends WebPlugin {
        async getCookies() {
          const cookies = document.cookie;
          const cookieMap = {};
          cookies.split(";").forEach((cookie) => {
            if (cookie.length <= 0)
              return;
            let [key, value] = cookie.replace(/=/, "CAP_COOKIE").split("CAP_COOKIE");
            key = decode(key).trim();
            value = decode(value).trim();
            cookieMap[key] = value;
          });
          return cookieMap;
        }
        async setCookie(options) {
          try {
            const encodedKey = encode(options.key);
            const encodedValue = encode(options.value);
            const expires = `; expires=${(options.expires || "").replace("expires=", "")}`;
            const path = (options.path || "/").replace("path=", "");
            const domain = options.url != null && options.url.length > 0 ? `domain=${options.url}` : "";
            document.cookie = `${encodedKey}=${encodedValue || ""}${expires}; path=${path}; ${domain};`;
          } catch (error) {
            return Promise.reject(error);
          }
        }
        async deleteCookie(options) {
          try {
            document.cookie = `${options.key}=; Max-Age=0`;
          } catch (error) {
            return Promise.reject(error);
          }
        }
        async clearCookies() {
          try {
            const cookies = document.cookie.split(";") || [];
            for (const cookie of cookies) {
              document.cookie = cookie.replace(/^ +/, "").replace(/=.*/, `=;expires=${(/* @__PURE__ */ new Date()).toUTCString()};path=/`);
            }
          } catch (error) {
            return Promise.reject(error);
          }
        }
        async clearAllCookies() {
          try {
            await this.clearCookies();
          } catch (error) {
            return Promise.reject(error);
          }
        }
      };
      CapacitorCookies = registerPlugin("CapacitorCookies", {
        web: () => new CapacitorCookiesPluginWeb()
      });
      readBlobAsBase64 = async (blob) => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const base64String = reader.result;
          resolve(base64String.indexOf(",") >= 0 ? base64String.split(",")[1] : base64String);
        };
        reader.onerror = (error) => reject(error);
        reader.readAsDataURL(blob);
      });
      normalizeHttpHeaders = (headers = {}) => {
        const originalKeys = Object.keys(headers);
        const loweredKeys = Object.keys(headers).map((k) => k.toLocaleLowerCase());
        const normalized = loweredKeys.reduce((acc, key, index) => {
          acc[key] = headers[originalKeys[index]];
          return acc;
        }, {});
        return normalized;
      };
      buildUrlParams = (params, shouldEncode = true) => {
        if (!params)
          return null;
        const output = Object.entries(params).reduce((accumulator, entry) => {
          const [key, value] = entry;
          let encodedValue;
          let item;
          if (Array.isArray(value)) {
            item = "";
            value.forEach((str) => {
              encodedValue = shouldEncode ? encodeURIComponent(str) : str;
              item += `${key}=${encodedValue}&`;
            });
            item.slice(0, -1);
          } else {
            encodedValue = shouldEncode ? encodeURIComponent(value) : value;
            item = `${key}=${encodedValue}`;
          }
          return `${accumulator}&${item}`;
        }, "");
        return output.substr(1);
      };
      buildRequestInit = (options, extra = {}) => {
        const output = Object.assign({ method: options.method || "GET", headers: options.headers }, extra);
        const headers = normalizeHttpHeaders(options.headers);
        const type = headers["content-type"] || "";
        if (typeof options.data === "string") {
          output.body = options.data;
        } else if (type.includes("application/x-www-form-urlencoded")) {
          const params = new URLSearchParams();
          for (const [key, value] of Object.entries(options.data || {})) {
            params.set(key, value);
          }
          output.body = params.toString();
        } else if (type.includes("multipart/form-data") || options.data instanceof FormData) {
          const form = new FormData();
          if (options.data instanceof FormData) {
            options.data.forEach((value, key) => {
              form.append(key, value);
            });
          } else {
            for (const key of Object.keys(options.data)) {
              form.append(key, options.data[key]);
            }
          }
          output.body = form;
          const headers2 = new Headers(output.headers);
          headers2.delete("content-type");
          output.headers = headers2;
        } else if (type.includes("application/json") || typeof options.data === "object") {
          output.body = JSON.stringify(options.data);
        }
        return output;
      };
      CapacitorHttpPluginWeb = class extends WebPlugin {
        /**
         * Perform an Http request given a set of options
         * @param options Options to build the HTTP request
         */
        async request(options) {
          const requestInit = buildRequestInit(options, options.webFetchExtra);
          const urlParams = buildUrlParams(options.params, options.shouldEncodeUrlParams);
          const url = urlParams ? `${options.url}?${urlParams}` : options.url;
          const response = await fetch(url, requestInit);
          const contentType = response.headers.get("content-type") || "";
          let { responseType = "text" } = response.ok ? options : {};
          if (contentType.includes("application/json")) {
            responseType = "json";
          }
          let data;
          let blob;
          switch (responseType) {
            case "arraybuffer":
            case "blob":
              blob = await response.blob();
              data = await readBlobAsBase64(blob);
              break;
            case "json":
              data = await response.json();
              break;
            case "document":
            case "text":
            default:
              data = await response.text();
          }
          const headers = {};
          response.headers.forEach((value, key) => {
            headers[key] = value;
          });
          return {
            data,
            headers,
            status: response.status,
            url: response.url
          };
        }
        /**
         * Perform an Http GET request given a set of options
         * @param options Options to build the HTTP request
         */
        async get(options) {
          return this.request(Object.assign(Object.assign({}, options), { method: "GET" }));
        }
        /**
         * Perform an Http POST request given a set of options
         * @param options Options to build the HTTP request
         */
        async post(options) {
          return this.request(Object.assign(Object.assign({}, options), { method: "POST" }));
        }
        /**
         * Perform an Http PUT request given a set of options
         * @param options Options to build the HTTP request
         */
        async put(options) {
          return this.request(Object.assign(Object.assign({}, options), { method: "PUT" }));
        }
        /**
         * Perform an Http PATCH request given a set of options
         * @param options Options to build the HTTP request
         */
        async patch(options) {
          return this.request(Object.assign(Object.assign({}, options), { method: "PATCH" }));
        }
        /**
         * Perform an Http DELETE request given a set of options
         * @param options Options to build the HTTP request
         */
        async delete(options) {
          return this.request(Object.assign(Object.assign({}, options), { method: "DELETE" }));
        }
      };
      CapacitorHttp = registerPlugin("CapacitorHttp", {
        web: () => new CapacitorHttpPluginWeb()
      });
    }
  });

  // node_modules/@capacitor/camera/dist/esm/definitions.js
  var CameraSource, CameraDirection, CameraResultType;
  var init_definitions = __esm({
    "node_modules/@capacitor/camera/dist/esm/definitions.js"() {
      (function(CameraSource2) {
        CameraSource2["Prompt"] = "PROMPT";
        CameraSource2["Camera"] = "CAMERA";
        CameraSource2["Photos"] = "PHOTOS";
      })(CameraSource || (CameraSource = {}));
      (function(CameraDirection2) {
        CameraDirection2["Rear"] = "REAR";
        CameraDirection2["Front"] = "FRONT";
      })(CameraDirection || (CameraDirection = {}));
      (function(CameraResultType2) {
        CameraResultType2["Uri"] = "uri";
        CameraResultType2["Base64"] = "base64";
        CameraResultType2["DataUrl"] = "dataUrl";
      })(CameraResultType || (CameraResultType = {}));
    }
  });

  // node_modules/@capacitor/camera/dist/esm/web.js
  var CameraWeb, Camera;
  var init_web = __esm({
    "node_modules/@capacitor/camera/dist/esm/web.js"() {
      init_dist();
      init_definitions();
      CameraWeb = class extends WebPlugin {
        async getPhoto(options) {
          return new Promise(async (resolve, reject) => {
            if (options.webUseInput || options.source === CameraSource.Photos) {
              this.fileInputExperience(options, resolve, reject);
            } else if (options.source === CameraSource.Prompt) {
              let actionSheet = document.querySelector("pwa-action-sheet");
              if (!actionSheet) {
                actionSheet = document.createElement("pwa-action-sheet");
                document.body.appendChild(actionSheet);
              }
              actionSheet.header = options.promptLabelHeader || "Photo";
              actionSheet.cancelable = false;
              actionSheet.options = [
                { title: options.promptLabelPhoto || "From Photos" },
                { title: options.promptLabelPicture || "Take Picture" }
              ];
              actionSheet.addEventListener("onSelection", async (e) => {
                const selection = e.detail;
                if (selection === 0) {
                  this.fileInputExperience(options, resolve, reject);
                } else {
                  this.cameraExperience(options, resolve, reject);
                }
              });
            } else {
              this.cameraExperience(options, resolve, reject);
            }
          });
        }
        async pickImages(_options) {
          return new Promise(async (resolve, reject) => {
            this.multipleFileInputExperience(resolve, reject);
          });
        }
        async cameraExperience(options, resolve, reject) {
          if (customElements.get("pwa-camera-modal")) {
            const cameraModal = document.createElement("pwa-camera-modal");
            cameraModal.facingMode = options.direction === CameraDirection.Front ? "user" : "environment";
            document.body.appendChild(cameraModal);
            try {
              await cameraModal.componentOnReady();
              cameraModal.addEventListener("onPhoto", async (e) => {
                const photo = e.detail;
                if (photo === null) {
                  reject(new CapacitorException("User cancelled photos app"));
                } else if (photo instanceof Error) {
                  reject(photo);
                } else {
                  resolve(await this._getCameraPhoto(photo, options));
                }
                cameraModal.dismiss();
                document.body.removeChild(cameraModal);
              });
              cameraModal.present();
            } catch (e) {
              this.fileInputExperience(options, resolve, reject);
            }
          } else {
            console.error(`Unable to load PWA Element 'pwa-camera-modal'. See the docs: https://capacitorjs.com/docs/web/pwa-elements.`);
            this.fileInputExperience(options, resolve, reject);
          }
        }
        fileInputExperience(options, resolve, reject) {
          let input = document.querySelector("#_capacitor-camera-input");
          const cleanup = () => {
            var _a;
            (_a = input.parentNode) === null || _a === void 0 ? void 0 : _a.removeChild(input);
          };
          if (!input) {
            input = document.createElement("input");
            input.id = "_capacitor-camera-input";
            input.type = "file";
            input.hidden = true;
            document.body.appendChild(input);
            input.addEventListener("change", (_e) => {
              const file = input.files[0];
              let format = "jpeg";
              if (file.type === "image/png") {
                format = "png";
              } else if (file.type === "image/gif") {
                format = "gif";
              }
              if (options.resultType === "dataUrl" || options.resultType === "base64") {
                const reader = new FileReader();
                reader.addEventListener("load", () => {
                  if (options.resultType === "dataUrl") {
                    resolve({
                      dataUrl: reader.result,
                      format
                    });
                  } else if (options.resultType === "base64") {
                    const b64 = reader.result.split(",")[1];
                    resolve({
                      base64String: b64,
                      format
                    });
                  }
                  cleanup();
                });
                reader.readAsDataURL(file);
              } else {
                resolve({
                  webPath: URL.createObjectURL(file),
                  format
                });
                cleanup();
              }
            });
            input.addEventListener("cancel", (_e) => {
              reject(new CapacitorException("User cancelled photos app"));
              cleanup();
            });
          }
          input.accept = "image/*";
          input.capture = true;
          if (options.source === CameraSource.Photos || options.source === CameraSource.Prompt) {
            input.removeAttribute("capture");
          } else if (options.direction === CameraDirection.Front) {
            input.capture = "user";
          } else if (options.direction === CameraDirection.Rear) {
            input.capture = "environment";
          }
          input.click();
        }
        multipleFileInputExperience(resolve, reject) {
          let input = document.querySelector("#_capacitor-camera-input-multiple");
          const cleanup = () => {
            var _a;
            (_a = input.parentNode) === null || _a === void 0 ? void 0 : _a.removeChild(input);
          };
          if (!input) {
            input = document.createElement("input");
            input.id = "_capacitor-camera-input-multiple";
            input.type = "file";
            input.hidden = true;
            input.multiple = true;
            document.body.appendChild(input);
            input.addEventListener("change", (_e) => {
              const photos = [];
              for (let i = 0; i < input.files.length; i++) {
                const file = input.files[i];
                let format = "jpeg";
                if (file.type === "image/png") {
                  format = "png";
                } else if (file.type === "image/gif") {
                  format = "gif";
                }
                photos.push({
                  webPath: URL.createObjectURL(file),
                  format
                });
              }
              resolve({ photos });
              cleanup();
            });
            input.addEventListener("cancel", (_e) => {
              reject(new CapacitorException("User cancelled photos app"));
              cleanup();
            });
          }
          input.accept = "image/*";
          input.click();
        }
        _getCameraPhoto(photo, options) {
          return new Promise((resolve, reject) => {
            const reader = new FileReader();
            const format = photo.type.split("/")[1];
            if (options.resultType === "uri") {
              resolve({
                webPath: URL.createObjectURL(photo),
                format,
                saved: false
              });
            } else {
              reader.readAsDataURL(photo);
              reader.onloadend = () => {
                const r = reader.result;
                if (options.resultType === "dataUrl") {
                  resolve({
                    dataUrl: r,
                    format,
                    saved: false
                  });
                } else {
                  resolve({
                    base64String: r.split(",")[1],
                    format,
                    saved: false
                  });
                }
              };
              reader.onerror = (e) => {
                reject(e);
              };
            }
          });
        }
        async checkPermissions() {
          if (typeof navigator === "undefined" || !navigator.permissions) {
            throw this.unavailable("Permissions API not available in this browser");
          }
          try {
            const permission = await window.navigator.permissions.query({
              name: "camera"
            });
            return {
              camera: permission.state,
              photos: "granted"
            };
          } catch (_a) {
            throw this.unavailable("Camera permissions are not available in this browser");
          }
        }
        async requestPermissions() {
          throw this.unimplemented("Not implemented on web.");
        }
        async pickLimitedLibraryPhotos() {
          throw this.unavailable("Not implemented on web.");
        }
        async getLimitedLibraryPhotos() {
          throw this.unavailable("Not implemented on web.");
        }
      };
      Camera = new CameraWeb();
    }
  });

  // node_modules/@capacitor/camera/dist/esm/index.js
  var Camera2;
  var init_esm = __esm({
    "node_modules/@capacitor/camera/dist/esm/index.js"() {
      init_dist();
      init_web();
      init_definitions();
      Camera2 = registerPlugin("Camera", {
        web: () => new CameraWeb()
      });
    }
  });

  // node_modules/@capacitor/geolocation/dist/esm/definitions.js
  var init_definitions2 = __esm({
    "node_modules/@capacitor/geolocation/dist/esm/definitions.js"() {
    }
  });

  // node_modules/@capacitor/geolocation/dist/esm/web.js
  var web_exports = {};
  __export(web_exports, {
    Geolocation: () => Geolocation,
    GeolocationWeb: () => GeolocationWeb
  });
  var GeolocationWeb, Geolocation;
  var init_web2 = __esm({
    "node_modules/@capacitor/geolocation/dist/esm/web.js"() {
      init_dist();
      GeolocationWeb = class extends WebPlugin {
        async getCurrentPosition(options) {
          return new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition((pos) => {
              resolve(pos);
            }, (err) => {
              reject(err);
            }, Object.assign({ enableHighAccuracy: false, timeout: 1e4, maximumAge: 0 }, options));
          });
        }
        async watchPosition(options, callback) {
          const id = navigator.geolocation.watchPosition((pos) => {
            callback(pos);
          }, (err) => {
            callback(null, err);
          }, Object.assign({ enableHighAccuracy: false, timeout: 1e4, maximumAge: 0, minimumUpdateInterval: 5e3 }, options));
          return `${id}`;
        }
        async clearWatch(options) {
          window.navigator.geolocation.clearWatch(parseInt(options.id, 10));
        }
        async checkPermissions() {
          if (typeof navigator === "undefined" || !navigator.permissions) {
            throw this.unavailable("Permissions API not available in this browser");
          }
          const permission = await window.navigator.permissions.query({
            name: "geolocation"
          });
          return { location: permission.state, coarseLocation: permission.state };
        }
        async requestPermissions() {
          throw this.unimplemented("Not implemented on web.");
        }
      };
      Geolocation = new GeolocationWeb();
    }
  });

  // node_modules/@capacitor/geolocation/dist/esm/index.js
  var Geolocation2;
  var init_esm2 = __esm({
    "node_modules/@capacitor/geolocation/dist/esm/index.js"() {
      init_dist();
      init_definitions2();
      Geolocation2 = registerPlugin("Geolocation", {
        web: () => Promise.resolve().then(() => (init_web2(), web_exports)).then((m) => new m.GeolocationWeb())
      });
    }
  });

  // node_modules/@capacitor-community/camera-preview/dist/esm/definitions.js
  var init_definitions3 = __esm({
    "node_modules/@capacitor-community/camera-preview/dist/esm/definitions.js"() {
    }
  });

  // node_modules/@capacitor-community/camera-preview/dist/esm/web.js
  var web_exports2 = {};
  __export(web_exports2, {
    CameraPreviewWeb: () => CameraPreviewWeb
  });
  var CameraPreviewWeb;
  var init_web3 = __esm({
    "node_modules/@capacitor-community/camera-preview/dist/esm/web.js"() {
      init_dist();
      CameraPreviewWeb = class extends WebPlugin {
        constructor() {
          super({
            name: "CameraPreview",
            platforms: ["web"]
          });
        }
        async start(options) {
          return new Promise(async (resolve, reject) => {
            var _a;
            await navigator.mediaDevices.getUserMedia({
              audio: !options.disableAudio,
              video: true
            }).then((stream) => {
              stream.getTracks().forEach((track) => track.stop());
            }).catch((error) => {
              reject(error);
            });
            const video = document.getElementById("video");
            const parent = document.getElementById(options.parent);
            if (!video) {
              const videoElement = document.createElement("video");
              videoElement.id = "video";
              videoElement.setAttribute("class", options.className || "");
              if (options.position !== "rear") {
                videoElement.setAttribute("style", "-webkit-transform: scaleX(-1); transform: scaleX(-1);");
              }
              const userAgent = navigator.userAgent.toLowerCase();
              const isSafari = userAgent.includes("safari") && !userAgent.includes("chrome");
              if (isSafari) {
                videoElement.setAttribute("autoplay", "true");
                videoElement.setAttribute("muted", "true");
                videoElement.setAttribute("playsinline", "true");
              }
              parent.appendChild(videoElement);
              if ((_a = navigator.mediaDevices) === null || _a === void 0 ? void 0 : _a.getUserMedia) {
                const constraints = {
                  video: {
                    width: { ideal: options.width },
                    height: { ideal: options.height }
                  }
                };
                if (options.position === "rear") {
                  constraints.video.facingMode = "environment";
                  this.isBackCamera = true;
                } else {
                  this.isBackCamera = false;
                }
                navigator.mediaDevices.getUserMedia(constraints).then(function(stream) {
                  videoElement.srcObject = stream;
                  videoElement.play();
                  resolve();
                }, (err) => {
                  reject(err);
                });
              }
            } else {
              reject({ message: "camera already started" });
            }
          });
        }
        async startRecordVideo() {
          throw this.unimplemented("Not implemented on web.");
        }
        async stopRecordVideo() {
          throw this.unimplemented("Not implemented on web.");
        }
        async stop() {
          const video = document.getElementById("video");
          if (video) {
            video.pause();
            const st = video.srcObject;
            const tracks = st.getTracks();
            for (const track of tracks) {
              track.stop();
            }
            video.remove();
          }
        }
        async capture(options) {
          return new Promise((resolve) => {
            const video = document.getElementById("video");
            const canvas = document.createElement("canvas");
            const context = canvas.getContext("2d");
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            if (!this.isBackCamera) {
              context.translate(video.videoWidth, 0);
              context.scale(-1, 1);
            }
            context.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);
            let base64EncodedImage;
            if (options.quality != void 0) {
              base64EncodedImage = canvas.toDataURL("image/jpeg", options.quality / 100).replace("data:image/jpeg;base64,", "");
            } else {
              base64EncodedImage = canvas.toDataURL("image/png").replace("data:image/png;base64,", "");
            }
            resolve({
              value: base64EncodedImage
            });
          });
        }
        async captureSample(_options) {
          return this.capture(_options);
        }
        async getSupportedFlashModes() {
          throw new Error("getSupportedFlashModes not supported under the web platform");
        }
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        async setFlashMode(_options) {
          throw new Error("setFlashMode not supported under the web platform");
        }
        async flip() {
          throw new Error("flip not supported under the web platform");
        }
        async setOpacity(_options) {
          const video = document.getElementById("video");
          if (!!video && !!_options["opacity"]) {
            video.style.setProperty("opacity", _options["opacity"].toString());
          }
        }
        async isCameraStarted() {
          throw this.unimplemented("Not implemented on web.");
        }
      };
    }
  });

  // node_modules/@capacitor-community/camera-preview/dist/esm/index.js
  var CameraPreview;
  var init_esm3 = __esm({
    "node_modules/@capacitor-community/camera-preview/dist/esm/index.js"() {
      init_dist();
      init_definitions3();
      CameraPreview = registerPlugin("CameraPreview", {
        web: () => Promise.resolve().then(() => (init_web3(), web_exports2)).then((m) => new m.CameraPreviewWeb())
      });
    }
  });

  // node_modules/@capacitor/app/dist/esm/definitions.js
  var init_definitions4 = __esm({
    "node_modules/@capacitor/app/dist/esm/definitions.js"() {
    }
  });

  // node_modules/@capacitor/app/dist/esm/web.js
  var web_exports3 = {};
  __export(web_exports3, {
    AppWeb: () => AppWeb
  });
  var AppWeb;
  var init_web4 = __esm({
    "node_modules/@capacitor/app/dist/esm/web.js"() {
      init_dist();
      AppWeb = class extends WebPlugin {
        constructor() {
          super();
          this.handleVisibilityChange = () => {
            const data = {
              isActive: document.hidden !== true
            };
            this.notifyListeners("appStateChange", data);
            if (document.hidden) {
              this.notifyListeners("pause", null);
            } else {
              this.notifyListeners("resume", null);
            }
          };
          document.addEventListener("visibilitychange", this.handleVisibilityChange, false);
        }
        exitApp() {
          throw this.unimplemented("Not implemented on web.");
        }
        async getInfo() {
          throw this.unimplemented("Not implemented on web.");
        }
        async getLaunchUrl() {
          return { url: "" };
        }
        async getState() {
          return { isActive: document.hidden !== true };
        }
        async minimizeApp() {
          throw this.unimplemented("Not implemented on web.");
        }
      };
    }
  });

  // node_modules/@capacitor/app/dist/esm/index.js
  var App;
  var init_esm4 = __esm({
    "node_modules/@capacitor/app/dist/esm/index.js"() {
      init_dist();
      init_definitions4();
      App = registerPlugin("App", {
        web: () => Promise.resolve().then(() => (init_web4(), web_exports3)).then((m) => new m.AppWeb())
      });
    }
  });

  // node_modules/@capacitor-mlkit/barcode-scanning/dist/esm/definitions.js
  var BarcodeFormat, BarcodeValueType, LensFacing, GoogleBarcodeScannerModuleInstallState;
  var init_definitions5 = __esm({
    "node_modules/@capacitor-mlkit/barcode-scanning/dist/esm/definitions.js"() {
      (function(BarcodeFormat2) {
        BarcodeFormat2["Aztec"] = "AZTEC";
        BarcodeFormat2["Codabar"] = "CODABAR";
        BarcodeFormat2["Code39"] = "CODE_39";
        BarcodeFormat2["Code93"] = "CODE_93";
        BarcodeFormat2["Code128"] = "CODE_128";
        BarcodeFormat2["DataMatrix"] = "DATA_MATRIX";
        BarcodeFormat2["Ean8"] = "EAN_8";
        BarcodeFormat2["Ean13"] = "EAN_13";
        BarcodeFormat2["Itf"] = "ITF";
        BarcodeFormat2["Pdf417"] = "PDF_417";
        BarcodeFormat2["QrCode"] = "QR_CODE";
        BarcodeFormat2["UpcA"] = "UPC_A";
        BarcodeFormat2["UpcE"] = "UPC_E";
      })(BarcodeFormat || (BarcodeFormat = {}));
      (function(BarcodeValueType2) {
        BarcodeValueType2["CalendarEvent"] = "CALENDAR_EVENT";
        BarcodeValueType2["ContactInfo"] = "CONTACT_INFO";
        BarcodeValueType2["DriversLicense"] = "DRIVERS_LICENSE";
        BarcodeValueType2["Email"] = "EMAIL";
        BarcodeValueType2["Geo"] = "GEO";
        BarcodeValueType2["Isbn"] = "ISBN";
        BarcodeValueType2["Phone"] = "PHONE";
        BarcodeValueType2["Product"] = "PRODUCT";
        BarcodeValueType2["Sms"] = "SMS";
        BarcodeValueType2["Text"] = "TEXT";
        BarcodeValueType2["Url"] = "URL";
        BarcodeValueType2["Wifi"] = "WIFI";
        BarcodeValueType2["Unknown"] = "UNKNOWN";
      })(BarcodeValueType || (BarcodeValueType = {}));
      (function(LensFacing2) {
        LensFacing2["Front"] = "FRONT";
        LensFacing2["Back"] = "BACK";
      })(LensFacing || (LensFacing = {}));
      (function(GoogleBarcodeScannerModuleInstallState2) {
        GoogleBarcodeScannerModuleInstallState2[GoogleBarcodeScannerModuleInstallState2["UNKNOWN"] = 0] = "UNKNOWN";
        GoogleBarcodeScannerModuleInstallState2[GoogleBarcodeScannerModuleInstallState2["PENDING"] = 1] = "PENDING";
        GoogleBarcodeScannerModuleInstallState2[GoogleBarcodeScannerModuleInstallState2["DOWNLOADING"] = 2] = "DOWNLOADING";
        GoogleBarcodeScannerModuleInstallState2[GoogleBarcodeScannerModuleInstallState2["CANCELED"] = 3] = "CANCELED";
        GoogleBarcodeScannerModuleInstallState2[GoogleBarcodeScannerModuleInstallState2["COMPLETED"] = 4] = "COMPLETED";
        GoogleBarcodeScannerModuleInstallState2[GoogleBarcodeScannerModuleInstallState2["FAILED"] = 5] = "FAILED";
        GoogleBarcodeScannerModuleInstallState2[GoogleBarcodeScannerModuleInstallState2["INSTALLING"] = 6] = "INSTALLING";
        GoogleBarcodeScannerModuleInstallState2[GoogleBarcodeScannerModuleInstallState2["DOWNLOAD_PAUSED"] = 7] = "DOWNLOAD_PAUSED";
      })(GoogleBarcodeScannerModuleInstallState || (GoogleBarcodeScannerModuleInstallState = {}));
    }
  });

  // node_modules/@capacitor-mlkit/barcode-scanning/dist/esm/web.js
  var web_exports4 = {};
  __export(web_exports4, {
    BarcodeScannerWeb: () => BarcodeScannerWeb
  });
  var BarcodeScannerWeb;
  var init_web5 = __esm({
    "node_modules/@capacitor-mlkit/barcode-scanning/dist/esm/web.js"() {
      init_dist();
      BarcodeScannerWeb = class extends WebPlugin {
        async startScan(_options) {
          throw this.createUnavailableException();
        }
        async stopScan() {
          throw this.createUnavailableException();
        }
        async readBarcodesFromImage(_options) {
          throw this.createUnavailableException();
        }
        async scan() {
          throw this.createUnavailableException();
        }
        async isSupported() {
          throw this.createUnavailableException();
        }
        async enableTorch() {
          throw this.createUnavailableException();
        }
        async disableTorch() {
          throw this.createUnavailableException();
        }
        async toggleTorch() {
          throw this.createUnavailableException();
        }
        async isTorchEnabled() {
          throw this.createUnavailableException();
        }
        async isTorchAvailable() {
          throw this.createUnavailableException();
        }
        async setZoomRatio(_options) {
          throw this.createUnavailableException();
        }
        async getZoomRatio() {
          throw this.createUnavailableException();
        }
        async getMinZoomRatio() {
          throw this.createUnavailableException();
        }
        async getMaxZoomRatio() {
          throw this.createUnavailableException();
        }
        async openSettings() {
          throw this.createUnavailableException();
        }
        async isGoogleBarcodeScannerModuleAvailable() {
          throw this.createUnavailableException();
        }
        async installGoogleBarcodeScannerModule() {
          throw this.createUnavailableException();
        }
        async checkPermissions() {
          throw this.createUnavailableException();
        }
        async requestPermissions() {
          throw this.createUnavailableException();
        }
        createUnavailableException() {
          return new CapacitorException("This Barcode Scanner plugin method is not available on this platform.", ExceptionCode.Unavailable);
        }
      };
    }
  });

  // node_modules/@capacitor-mlkit/barcode-scanning/dist/esm/index.js
  var BarcodeScanner;
  var init_esm5 = __esm({
    "node_modules/@capacitor-mlkit/barcode-scanning/dist/esm/index.js"() {
      init_dist();
      init_definitions5();
      BarcodeScanner = registerPlugin("BarcodeScanner", {
        web: () => Promise.resolve().then(() => (init_web5(), web_exports4)).then((m) => new m.BarcodeScannerWeb())
      });
    }
  });

  // node_modules/@capacitor-community/text-to-speech/dist/esm/definitions.js
  var init_definitions6 = __esm({
    "node_modules/@capacitor-community/text-to-speech/dist/esm/definitions.js"() {
    }
  });

  // node_modules/@capacitor-community/text-to-speech/dist/esm/web.js
  var web_exports5 = {};
  __export(web_exports5, {
    TextToSpeechWeb: () => TextToSpeechWeb
  });
  var TextToSpeechWeb;
  var init_web6 = __esm({
    "node_modules/@capacitor-community/text-to-speech/dist/esm/web.js"() {
      init_dist();
      TextToSpeechWeb = class extends WebPlugin {
        constructor() {
          super();
          this.speechSynthesis = null;
          if ("speechSynthesis" in window) {
            this.speechSynthesis = window.speechSynthesis;
            window.addEventListener("beforeunload", () => {
              this.stop();
            });
          }
        }
        async speak(options) {
          if (!this.speechSynthesis) {
            this.throwUnsupportedError();
          }
          await this.stop();
          const speechSynthesis = this.speechSynthesis;
          const utterance = this.createSpeechSynthesisUtterance(options);
          return new Promise((resolve, reject) => {
            utterance.onend = () => {
              resolve();
            };
            utterance.onerror = (event) => {
              reject(event);
            };
            speechSynthesis.speak(utterance);
          });
        }
        async stop() {
          if (!this.speechSynthesis) {
            this.throwUnsupportedError();
          }
          this.speechSynthesis.cancel();
        }
        async getSupportedLanguages() {
          const voices = this.getSpeechSynthesisVoices();
          const languages = voices.map((voice) => voice.lang);
          const filteredLanguages = languages.filter((v, i, a) => a.indexOf(v) == i);
          return { languages: filteredLanguages };
        }
        async getSupportedVoices() {
          const voices = this.getSpeechSynthesisVoices();
          return { voices };
        }
        async isLanguageSupported(options) {
          const result = await this.getSupportedLanguages();
          const isLanguageSupported = result.languages.includes(options.lang);
          return { supported: isLanguageSupported };
        }
        async openInstall() {
          this.throwUnimplementedError();
        }
        createSpeechSynthesisUtterance(options) {
          const voices = this.getSpeechSynthesisVoices();
          const utterance = new SpeechSynthesisUtterance();
          const { text, lang, rate, pitch, volume, voice } = options;
          if (voice) {
            utterance.voice = voices[voice];
          }
          if (volume) {
            utterance.volume = volume >= 0 && volume <= 1 ? volume : 1;
          }
          if (rate) {
            utterance.rate = rate >= 0.1 && rate <= 10 ? rate : 1;
          }
          if (pitch) {
            utterance.pitch = pitch >= 0 && pitch <= 2 ? pitch : 2;
          }
          if (lang) {
            utterance.lang = lang;
          }
          utterance.text = text;
          return utterance;
        }
        getSpeechSynthesisVoices() {
          if (!this.speechSynthesis) {
            this.throwUnsupportedError();
          }
          if (!this.supportedVoices || this.supportedVoices.length < 1) {
            this.supportedVoices = this.speechSynthesis.getVoices();
          }
          return this.supportedVoices;
        }
        throwUnsupportedError() {
          throw this.unavailable("SpeechSynthesis API not available in this browser.");
        }
        throwUnimplementedError() {
          throw this.unimplemented("Not implemented on web.");
        }
      };
    }
  });

  // node_modules/@capacitor-community/text-to-speech/dist/esm/index.js
  var TextToSpeech;
  var init_esm6 = __esm({
    "node_modules/@capacitor-community/text-to-speech/dist/esm/index.js"() {
      init_dist();
      init_definitions6();
      TextToSpeech = registerPlugin("TextToSpeech", {
        web: () => Promise.resolve().then(() => (init_web6(), web_exports5)).then((m) => new m.TextToSpeechWeb())
      });
      if ("speechSynthesis" in window) {
        window.speechSynthesis;
      }
    }
  });

  // node_modules/@capgo/capacitor-updater/dist/esm/definitions.js
  var init_definitions7 = __esm({
    "node_modules/@capgo/capacitor-updater/dist/esm/definitions.js"() {
    }
  });

  // node_modules/@capgo/capacitor-updater/dist/esm/web.js
  var web_exports6 = {};
  __export(web_exports6, {
    CapacitorUpdaterWeb: () => CapacitorUpdaterWeb
  });
  var BUNDLE_BUILTIN, CapacitorUpdaterWeb;
  var init_web7 = __esm({
    "node_modules/@capgo/capacitor-updater/dist/esm/web.js"() {
      init_dist();
      BUNDLE_BUILTIN = {
        status: "success",
        version: "",
        downloaded: "1970-01-01T00:00:00.000Z",
        id: "builtin",
        checksum: ""
      };
      CapacitorUpdaterWeb = class extends WebPlugin {
        async setStatsUrl(options) {
          console.warn("Cannot setStatsUrl in web", options);
          return;
        }
        async setUpdateUrl(options) {
          console.warn("Cannot setUpdateUrl in web", options);
          return;
        }
        async setChannelUrl(options) {
          console.warn("Cannot setChannelUrl in web", options);
          return;
        }
        async download(options) {
          console.warn("Cannot download version in web", options);
          return BUNDLE_BUILTIN;
        }
        async next(options) {
          console.warn("Cannot set next version in web", options);
          return BUNDLE_BUILTIN;
        }
        async isAutoUpdateEnabled() {
          console.warn("Cannot get isAutoUpdateEnabled in web");
          return { enabled: false };
        }
        async set(options) {
          console.warn("Cannot set active bundle in web", options);
          return;
        }
        async getDeviceId() {
          console.warn("Cannot get ID in web");
          return { deviceId: "default" };
        }
        async getBuiltinVersion() {
          console.warn("Cannot get version in web");
          return { version: "default" };
        }
        async getPluginVersion() {
          console.warn("Cannot get plugin version in web");
          return { version: "default" };
        }
        async delete(options) {
          console.warn("Cannot delete bundle in web", options);
        }
        async list() {
          console.warn("Cannot list bundles in web");
          return { bundles: [] };
        }
        async reset(options) {
          console.warn("Cannot reset version in web", options);
        }
        async current() {
          console.warn("Cannot get current bundle in web");
          return { bundle: BUNDLE_BUILTIN, native: "0.0.0" };
        }
        async reload() {
          console.warn("Cannot reload current bundle in web");
          return;
        }
        async getLatest() {
          console.warn("Cannot getLatest current bundle in web");
          return {
            version: "0.0.0",
            message: "Cannot getLatest current bundle in web"
          };
        }
        async setChannel(options) {
          console.warn("Cannot setChannel in web", options);
          return {
            status: "error",
            error: "Cannot setChannel in web"
          };
        }
        async unsetChannel(options) {
          console.warn("Cannot unsetChannel in web", options);
          return;
        }
        async setCustomId(options) {
          console.warn("Cannot setCustomId in web", options);
          return;
        }
        async getChannel() {
          console.warn("Cannot getChannel in web");
          return {
            status: "error",
            error: "Cannot getChannel in web"
          };
        }
        async notifyAppReady() {
          console.warn("Cannot notify App Ready in web");
          return { bundle: BUNDLE_BUILTIN };
        }
        async setMultiDelay(options) {
          console.warn("Cannot setMultiDelay in web", options === null || options === void 0 ? void 0 : options.delayConditions);
          return;
        }
        async setDelay(option) {
          console.warn("Cannot setDelay in web", option);
          return;
        }
        async cancelDelay() {
          console.warn("Cannot cancelDelay in web");
          return;
        }
        async isAutoUpdateAvailable() {
          console.warn("Cannot isAutoUpdateAvailable in web");
          return { available: false };
        }
        async getCurrentBundle() {
          console.warn("Cannot get current bundle in web");
          return BUNDLE_BUILTIN;
        }
        async getNextBundle() {
          console.warn("Cannot get next bundle in web");
          return null;
        }
      };
    }
  });

  // node_modules/@capgo/capacitor-updater/dist/esm/index.js
  var CapacitorUpdater;
  var init_esm7 = __esm({
    "node_modules/@capgo/capacitor-updater/dist/esm/index.js"() {
      init_dist();
      init_definitions7();
      CapacitorUpdater = registerPlugin("CapacitorUpdater", {
        web: () => Promise.resolve().then(() => (init_web7(), web_exports6)).then((m) => new m.CapacitorUpdaterWeb())
      });
    }
  });

  // src/native.js
  var require_native = __commonJS({
    "src/native.js"() {
      init_dist();
      init_esm();
      init_esm2();
      init_esm3();
      init_esm4();
      init_esm5();
      init_esm6();
      init_esm7();
      async function takeSelfie(direction) {
        if (!Capacitor.isNativePlatform()) return captureWebPhoto(direction === "REAR" ? "environment" : "user", 960);
        try {
          const photo = await Camera2.getPhoto({
            quality: 70,
            allowEditing: false,
            resultType: CameraResultType.DataUrl,
            source: CameraSource.Camera,
            // forces live camera, never the gallery (FR-K05)
            direction: direction === "REAR" ? "REAR" : "FRONT",
            saveToGallery: false
          });
          return { ok: true, dataUrl: photo.dataUrl };
        } catch (err) {
          return { ok: false, error: err && err.message || "Camera unavailable or permission denied" };
        }
      }
      var CAMERA_PREVIEW_PARENT_ID = "camera-preview-parent";
      function cameraError(error) {
        if (error.name === "NotAllowedError") return "Camera access is blocked. Allow Camera for this site, then try again.";
        if (error.name === "NotFoundError") return "No camera was found on this device.";
        if (error.name === "NotReadableError") return "The camera is busy. Close other apps using it and try again.";
        return error.message || "Could not open the camera.";
      }
      function stopWebCamera(video) {
        video?.srcObject?.getTracks().forEach((track) => track.stop());
        if (video) video.srcObject = null;
      }
      async function startWebCamera(video, facingMode) {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Open this app over HTTPS in a browser that supports camera access.");
        const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facingMode } } });
        if (!video.isConnected) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = stream;
        try {
          await video.play();
        } catch (error) {
          stopWebCamera(video);
          throw error;
        }
      }
      function captureWebFrame(video, maxSize, quality) {
        if (!video?.videoWidth || !video.videoHeight) throw new Error("Camera is still starting. Try again in a moment.");
        const scale = Math.min(1, maxSize / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
        return { ok: true, dataUrl: canvas.toDataURL("image/jpeg", quality) };
      }
      function captureWebPhoto(facingMode, maxSize) {
        return new Promise((resolve) => {
          const dialog = document.createElement("dialog");
          dialog.className = "web-camera-dialog";
          dialog.setAttribute("aria-labelledby", "liveCameraTitle");
          dialog.innerHTML = `
      <h3 id="liveCameraTitle">Live camera</h3>
      <video autoplay muted playsinline></video>
      <p role="status">Waiting for camera permission\u2026</p>
      <div class="web-camera-actions">
        <button type="button" class="btn primary" data-capture disabled>Take photo</button>
        <button type="button" class="btn secondary" data-close>Cancel</button>
      </div>`;
          document.body.appendChild(dialog);
          const video = dialog.querySelector("video");
          const status = dialog.querySelector('[role="status"]');
          const button = dialog.querySelector("[data-capture]");
          let result = { ok: false, cancelled: true };
          dialog.addEventListener("close", () => {
            stopWebCamera(video);
            dialog.remove();
            resolve(result);
          }, { once: true });
          dialog.querySelector("[data-close]").onclick = () => dialog.close();
          button.onclick = () => {
            try {
              result = captureWebFrame(video, maxSize, 0.85);
              dialog.close();
            } catch (error) {
              status.textContent = cameraError(error);
            }
          };
          dialog.showModal();
          startWebCamera(video, facingMode).then(() => {
            if (!dialog.open) return;
            status.textContent = "Camera ready.";
            button.disabled = false;
          }).catch((error) => {
            status.textContent = cameraError(error);
          });
        });
      }
      async function startFacePreview() {
        try {
          if (!Capacitor.isNativePlatform()) {
            await stopFacePreview();
            const parent = document.createElement("div");
            parent.id = CAMERA_PREVIEW_PARENT_ID;
            const video = document.createElement("video");
            video.autoplay = video.muted = video.playsInline = true;
            parent.appendChild(video);
            document.body.appendChild(parent);
            await startWebCamera(video, "user");
            return { ok: true };
          }
          await CameraPreview.start({
            position: "front",
            toBack: true,
            width: Math.round(window.innerWidth),
            height: Math.round(window.innerHeight),
            x: 0,
            y: 0,
            enableOpacity: false,
            disableAudio: true
          });
          return { ok: true };
        } catch (err) {
          if (!Capacitor.isNativePlatform()) await stopFacePreview();
          return { ok: false, error: cameraError(err) };
        }
      }
      async function stopFacePreview() {
        if (Capacitor.isNativePlatform()) {
          try {
            await CameraPreview.stop();
          } catch (err) {
          }
          return;
        }
        const parent = document.getElementById(CAMERA_PREVIEW_PARENT_ID);
        stopWebCamera(parent?.querySelector("video"));
        parent?.remove();
      }
      function downscaleDataUrl(dataUrl, maxDim, quality) {
        return new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL("image/jpeg", quality));
          };
          img.onerror = () => resolve(dataUrl);
          img.src = dataUrl;
        });
      }
      async function grabPreviewSample() {
        try {
          if (!Capacitor.isNativePlatform()) return captureWebFrame(document.querySelector("#camera-preview-parent video"), 360, 0.6);
          const result = await CameraPreview.captureSample({ quality: 50 });
          const dataUrl = await downscaleDataUrl("data:image/jpeg;base64," + result.value, 360, 0.6);
          return { ok: true, dataUrl };
        } catch (err) {
          return { ok: false, error: err && err.message || "Could not sample preview frame" };
        }
      }
      async function capturePreviewPhoto() {
        try {
          if (!Capacitor.isNativePlatform()) return captureWebFrame(document.querySelector("#camera-preview-parent video"), 960, 0.8);
          const result = await CameraPreview.capture({ width: 1280, height: 960, quality: 80 });
          return { ok: true, dataUrl: "data:image/jpeg;base64," + result.value };
        } catch (err) {
          return { ok: false, error: err && err.message || "Could not capture photo" };
        }
      }
      async function scanQrCode() {
        try {
          const { supported } = await BarcodeScanner.isSupported();
          if (!supported) return { ok: false, error: "QR scanning is not supported on this phone" };
          const mod = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable().catch(() => ({ available: true }));
          if (!mod.available) {
            await BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => {
            });
            return { ok: false, error: "Setting up the scanner \u2014 wait a minute and try again" };
          }
          const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] });
          if (!barcodes || !barcodes.length) return { ok: false, cancelled: true };
          return { ok: true, text: barcodes[0].rawValue };
        } catch (err) {
          const msg = err && err.message || "";
          if (/cancel/i.test(msg)) return { ok: false, cancelled: true };
          return { ok: false, error: msg || "Could not open the QR scanner" };
        }
      }
      async function scanQrFromPhoto() {
        if (!Capacitor.isNativePlatform()) {
          const photo2 = await captureWebPhoto("environment", 2400);
          return photo2.ok ? { ok: false, dataUrl: photo2.dataUrl } : photo2;
        }
        let photo;
        try {
          photo = await Camera2.getPhoto({
            quality: 95,
            allowEditing: false,
            resultType: CameraResultType.Uri,
            source: CameraSource.Camera,
            direction: "REAR",
            saveToGallery: false
          });
        } catch (err) {
          const msg = err && err.message || "";
          return { ok: false, cancelled: /cancel/i.test(msg), error: msg || "Camera unavailable" };
        }
        try {
          const { barcodes } = await BarcodeScanner.readBarcodesFromImage({ path: photo.path, formats: [BarcodeFormat.QrCode] });
          if (barcodes && barcodes.length && barcodes[0].rawValue) return { ok: true, text: barcodes[0].rawValue };
        } catch (err) {
        }
        try {
          const blob = await (await fetch(photo.webPath)).blob();
          const dataUrl = await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = reject;
            r.readAsDataURL(blob);
          });
          return { ok: false, dataUrl: await downscaleDataUrl(dataUrl, 2400, 0.92) };
        } catch (err) {
          return { ok: false, error: "Could not read the photo" };
        }
      }
      async function takeDocumentPhoto() {
        if (!Capacitor.isNativePlatform()) return captureWebPhoto("environment", 1600);
        try {
          const photo = await Camera2.getPhoto({
            quality: 80,
            width: 1600,
            allowEditing: false,
            resultType: CameraResultType.DataUrl,
            source: CameraSource.Camera,
            direction: "REAR",
            saveToGallery: false
          });
          return { ok: true, dataUrl: photo.dataUrl };
        } catch (err) {
          return { ok: false, error: err && err.message || "Camera unavailable or permission denied" };
        }
      }
      async function speakText(text, lang) {
        try {
          await TextToSpeech.stop().catch(() => {
          });
          await TextToSpeech.speak({ text, lang: lang || "hi-IN", rate: 0.9, pitch: 1, volume: 1, category: "playback" });
          return { ok: true };
        } catch (err) {
          try {
            if (window.speechSynthesis) {
              window.speechSynthesis.cancel();
              const u = new SpeechSynthesisUtterance(text);
              u.lang = lang || "hi-IN";
              window.speechSynthesis.speak(u);
              return { ok: true };
            }
          } catch (e) {
          }
          return { ok: false, error: err && err.message || "Voice unavailable" };
        }
      }
      async function stopSpeaking() {
        try {
          await TextToSpeech.stop();
        } catch (e) {
          try {
            window.speechSynthesis && window.speechSynthesis.cancel();
          } catch (e2) {
          }
        }
      }
      var DeviceIntegrity = registerPlugin("DeviceIntegrity");
      async function mockLocationCheck() {
        try {
          return { ok: true, ...await DeviceIntegrity.mockLocation() };
        } catch (err) {
          return { ok: false, error: err && err.message || "unavailable" };
        }
      }
      async function deviceClock() {
        try {
          return { ok: true, ...await DeviceIntegrity.clock() };
        } catch (err) {
          return { ok: false, error: err && err.message || "unavailable" };
        }
      }
      async function setKeepAwake(on) {
        try {
          return { ok: true, ...await DeviceIntegrity.setKeepAwake({ on: !!on }) };
        } catch (err) {
          return { ok: false, error: err && err.message || "unavailable" };
        }
      }
      async function setKioskMode(on) {
        try {
          return { ok: true, ...await DeviceIntegrity.setKioskMode({ on: !!on }) };
        } catch (err) {
          return { ok: false, error: err && err.message || "unavailable" };
        }
      }
      async function requestHomeLauncher() {
        try {
          return { ok: true, ...await DeviceIntegrity.requestHomeLauncher() };
        } catch (err) {
          return { ok: false, error: err && err.message || "unavailable" };
        }
      }
      async function requestOverlayPermission() {
        try {
          return { ok: true, ...await DeviceIntegrity.requestOverlayPermission() };
        } catch (err) {
          return { ok: false, error: err && err.message || "unavailable" };
        }
      }
      async function getPosition() {
        try {
          const perm = await Geolocation2.requestPermissions().catch(() => null);
          const pos = await Geolocation2.getCurrentPosition({ enableHighAccuracy: true, timeout: 15e3 });
          return {
            ok: true,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy
          };
        } catch (err) {
          return { ok: false, error: err && err.message || "Location unavailable or permission denied" };
        }
      }
      function onBackButton(handler) {
        App.addListener("backButton", () => handler());
      }
      async function minimizeApp() {
        try {
          await App.minimizeApp();
        } catch (err) {
        }
      }
      var pendingOtaCheck;
      async function prepareOtaUpdate() {
        const base = typeof getApiBase === "function" ? getApiBase() : null;
        if (!base) throw new Error("Set the app server address first.");
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15e3);
        let latest;
        try {
          const res = await fetch(base + "/api/app/ota/latest", { cache: "no-store", signal: controller.signal });
          if (!res.ok) throw new Error(`App update check failed (${res.status}).`);
          latest = await res.json();
        } finally {
          clearTimeout(timeout);
        }
        const current = await CapacitorUpdater.current();
        if (!latest?.version || !latest.url || current.bundle.version === latest.version) return null;
        const queued = await CapacitorUpdater.getNextBundle();
        if (queued?.version === latest.version && queued.status !== "error") return queued;
        const { bundles } = await CapacitorUpdater.list();
        const downloaded = bundles.find((bundle2) => bundle2.version === latest.version && ["success", "pending"].includes(bundle2.status));
        const bundle = downloaded || await CapacitorUpdater.download({ url: latest.url, version: latest.version });
        return CapacitorUpdater.next({ id: bundle.id });
      }
      function checkForOtaUpdate() {
        if (!pendingOtaCheck) pendingOtaCheck = prepareOtaUpdate().finally(() => {
          pendingOtaCheck = null;
        });
        return pendingOtaCheck;
      }
      async function checkOtaInBackground() {
        try {
          await checkForOtaUpdate();
        } catch (err) {
          console.log("[OTA] update check failed:", err?.message || err);
        }
      }
      async function getOtaStatus() {
        const { native, bundle } = await CapacitorUpdater.current();
        return { native, active: bundle.version || "built-in" };
      }
      async function applyOtaUpdate() {
        const bundle = await checkForOtaUpdate();
        if (!bundle) return false;
        await CapacitorUpdater.set({ id: bundle.id });
        return true;
      }
      if (Capacitor.isNativePlatform()) {
        CapacitorUpdater.notifyAppReady().catch(() => {
        });
        checkOtaInBackground();
        App.addListener("appStateChange", ({ isActive }) => {
          if (isActive) checkOtaInBackground();
        });
      }
      window.TSGNative = {
        mockLocationCheck,
        deviceClock,
        setKeepAwake,
        setKioskMode,
        requestOverlayPermission,
        requestHomeLauncher,
        takeSelfie,
        scanQrCode,
        scanQrFromPhoto,
        takeDocumentPhoto,
        speakText,
        stopSpeaking,
        getPosition,
        startFacePreview,
        stopFacePreview,
        grabPreviewSample,
        capturePreviewPhoto,
        onBackButton,
        minimizeApp,
        ...Capacitor.isNativePlatform() ? { getOtaStatus, applyOtaUpdate } : {}
      };
    }
  });
  require_native();
})();
/*! Bundled license information:

@capacitor/core/dist/index.js:
  (*! Capacitor: https://capacitorjs.com/ - MIT License *)
*/
