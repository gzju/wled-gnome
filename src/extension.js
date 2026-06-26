import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as Slider from 'resource:///org/gnome/shell/ui/slider.js';

export default class WledExtension extends Extension {
  enable() {
    this._isActive = true;
    this._settings = this.getSettings();
    this._session = new Soup.Session();
    this._state = {
      on: false,
      bri: 128,
    };
    this._syncingToggle = false;
    this._syncingBrightness = false;
    this._autoSyncTimeoutId = 0;
    this._menuOpenSignalId = 0;
    this._toggleSignalId = 0;
    this._brightnessSignalId = 0;
    this._addressActivateSignalId = 0;
    this._menuOpen = false;
    this._syncInFlight = false;
    this._pollIntervalOpenSec = 2;
    this._pollIntervalClosedSec = 0;
    this._currentPollIntervalSec = this._pollIntervalClosedSec;
    this._lastTransport = 'HTTP';

    this._indicator = new PanelMenu.Button(0.0, 'WLED Control', false);

    const icon = new St.Icon({
      icon_name: 'weather-clear-symbolic',
      style_class: 'system-status-icon',
    });
    this._indicator.add_child(icon);

    this._statusItem = new PopupMenu.PopupMenuItem('WLED: loading...');
    this._statusItem.reactive = false;
    this._indicator.menu.addMenuItem(this._statusItem);

    this._toggleItem = new PopupMenu.PopupSwitchMenuItem('Power', false);
    this._toggleSignalId =
        this._toggleItem.connect('toggled', async (_item, state) => {
          if (this._syncingToggle) {
            return;
          }
          await this._setState({on: state});
        });
    this._indicator.menu.addMenuItem(this._toggleItem);

    const brightnessSliderItem = new PopupMenu.PopupBaseMenuItem({
      reactive: false,
      can_focus: false,
    });

    this._brightnessLabel = new St.Label({
      text: 'Brightness: 128',
      x_expand: true,
    });
    brightnessSliderItem.add_child(this._brightnessLabel);

    this._brightnessSlider = new Slider.Slider(this._state.bri / 255);
    this._brightnessSlider.width = 140;
    brightnessSliderItem.add_child(this._brightnessSlider);

    this._brightnessSignalId =
        this._brightnessSlider.connect('notify::value', () => {
          if (!this._isActive || !this._brightnessSlider ||
              this._syncingBrightness) {
            return;
          }

          const bri = Math.max(
              1, Math.min(255, Math.round(this._brightnessSlider.value * 255)));
          this._state.bri = bri;
          this._updateBrightnessLabel();
          this._queueBrightnessApply(bri);
        });
    this._indicator.menu.addMenuItem(brightnessSliderItem);

    this._indicator.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

    const quickColorsSubMenu =
        new PopupMenu.PopupSubMenuMenuItem('Quick Colors');
    const quickColors = [
      {name: 'Warm White', rgb: [255, 214, 170]},
      {name: 'Cool White', rgb: [220, 235, 255]},
      {name: 'Red', rgb: [255, 0, 0]},
      {name: 'Green', rgb: [0, 255, 80]},
      {name: 'Blue', rgb: [0, 110, 255]},
      {name: 'Purple', rgb: [170, 60, 255]},
      {name: 'Orange', rgb: [255, 120, 0]},
    ];

    quickColors.forEach(color => {
      const item = new PopupMenu.PopupMenuItem(color.name);
      item.connect('activate', async () => {
        await this._setColor(color.rgb);
      });
      quickColorsSubMenu.menu.addMenuItem(item);
    });
    this._indicator.menu.addMenuItem(quickColorsSubMenu);

    const addressSubMenu = new PopupMenu.PopupSubMenuMenuItem('WLED Address');

    const entryItem = new PopupMenu.PopupBaseMenuItem({
      reactive: false,
      can_focus: false,
    });
    this._addressEntry = new St.Entry({
      text: this._settings.get_string('wled-url'),
      hint_text: 'http://192.168.1.50',
      track_hover: true,
      can_focus: true,
      x_expand: true,
      style_class: 'wled-url-entry',
    });
    this._addressActivateSignalId =
        this._addressEntry.clutter_text.connect('activate', () => {
          this._saveAddressAndRefresh().catch(logError);
        });
    entryItem.add_child(this._addressEntry);
    addressSubMenu.menu.addMenuItem(entryItem);

    const saveAddressItem = new PopupMenu.PopupMenuItem('Save address');
    saveAddressItem.connect('activate', async () => {
      await this._saveAddressAndRefresh();
    });
    addressSubMenu.menu.addMenuItem(saveAddressItem);

    this._indicator.menu.addMenuItem(addressSubMenu);

    Main.panel.addToStatusArea(this.uuid, this._indicator);

    this._menuOpenSignalId =
        this._indicator.menu.connect('open-state-changed', (_menu, isOpen) => {
          this._menuOpen = isOpen;
          const nextInterval =
              isOpen ? this._pollIntervalOpenSec : this._pollIntervalClosedSec;
          this._rescheduleAutoSync(nextInterval);

          if (isOpen) {
            this._refreshStateSafe().catch(logError);
          }
        });

    this._refreshState().catch(error => {
      this._setOfflineStatus('WLED: offline');
      logError(error);
    });

    this._startAutoSync();
  }

  disable() {
    this._isActive = false;

    if (this._menuOpenSignalId && this._indicator?.menu) {
      this._indicator.menu.disconnect(this._menuOpenSignalId);
      this._menuOpenSignalId = 0;
    }

    if (this._toggleSignalId && this._toggleItem) {
      this._toggleItem.disconnect(this._toggleSignalId);
      this._toggleSignalId = 0;
    }

    if (this._brightnessSignalId && this._brightnessSlider) {
      this._brightnessSlider.disconnect(this._brightnessSignalId);
      this._brightnessSignalId = 0;
    }

    if (this._addressActivateSignalId && this._addressEntry?.clutter_text) {
      this._addressEntry.clutter_text.disconnect(this._addressActivateSignalId);
      this._addressActivateSignalId = 0;
    }

    if (this._autoSyncTimeoutId) {
      GLib.Source.remove(this._autoSyncTimeoutId);
      this._autoSyncTimeoutId = 0;
    }

    if (this._session) {
      this._session.abort();
    }

    if (this._statusItem) {
      this._statusItem.destroy();
    }

    if (this._toggleItem) {
      this._toggleItem.destroy();
    }

    if (this._brightnessLabel) {
      this._brightnessLabel.destroy();
    }

    if (this._brightnessSlider) {
      this._brightnessSlider.destroy();
    }

    if (this._addressEntry) {
      this._addressEntry.destroy();
    }

    if (this._indicator) {
      this._indicator.destroy();
      this._indicator = null;
    }

    this._statusItem = null;
    this._toggleItem = null;
    this._brightnessLabel = null;
    this._brightnessSlider = null;
    this._addressEntry = null;
    this._syncingToggle = false;
    this._syncingBrightness = false;
    this._syncInFlight = false;
    this._settings = null;
    this._session = null;
    this._state = null;

    if (this._brightnessTimeoutId) {
      GLib.Source.remove(this._brightnessTimeoutId);
      this._brightnessTimeoutId = 0;
    }
  }

  _baseUrl() {
    return this._settings.get_string('wled-url').replace(/\/$/, '');
  }

  _startAutoSync() {
    if (!this._isActive) {
      return;
    }

    // Polling starts only when the menu is opened.
    this._rescheduleAutoSync(0);
  }

  _rescheduleAutoSync(intervalSec) {
    if (!this._isActive) {
      return;
    }

    if (this._autoSyncTimeoutId) {
      GLib.Source.remove(this._autoSyncTimeoutId);
      this._autoSyncTimeoutId = 0;
    }

    this._currentPollIntervalSec = intervalSec;
    if (intervalSec <= 0) {
      return;
    }

    this._autoSyncTimeoutId =
        GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, intervalSec, () => {
          this._autoSyncTimeoutId = 0;
          this._refreshStateSafe().catch(logError);
          const next = this._menuOpen ? this._pollIntervalOpenSec :
                                        this._pollIntervalClosedSec;
          this._rescheduleAutoSync(next);
          return GLib.SOURCE_REMOVE;
        });
  }

  async _refreshStateSafe() {
    if (this._syncInFlight || !this._isActive) {
      return;
    }

    this._syncInFlight = true;
    try {
      await this._refreshState();
    } finally {
      this._syncInFlight = false;
    }
  }


  async _httpGet(path) {
    if (!this._isActive || !this._settings || !this._session) {
      return null;
    }

    const message = Soup.Message.new('GET', `${this._baseUrl()}${path}`);
    const timeoutMs = this._settings.get_int('request-timeout-ms');

    const cancellable = new Gio.Cancellable();
    const timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
      cancellable.cancel();
      return GLib.SOURCE_REMOVE;
    });

    try {
      const bytes = await this._session.send_and_read_async(
          message, GLib.PRIORITY_DEFAULT, cancellable);
      return JSON.parse(new TextDecoder().decode(bytes.get_data()));
    } finally {
      GLib.Source.remove(timeoutId);
    }
  }

  async _httpPost(path, payload) {
    if (!this._isActive || !this._settings || !this._session) {
      return;
    }

    const message = Soup.Message.new('POST', `${this._baseUrl()}${path}`);
    const bodyBytes =
        new GLib.Bytes(new TextEncoder().encode(JSON.stringify(payload)));
    message.set_request_body_from_bytes('application/json', bodyBytes);

    const timeoutMs = this._settings.get_int('request-timeout-ms');
    const cancellable = new Gio.Cancellable();
    const timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
      cancellable.cancel();
      return GLib.SOURCE_REMOVE;
    });

    try {
      await this._session.send_and_read_async(
          message, GLib.PRIORITY_DEFAULT, cancellable);
    } finally {
      GLib.Source.remove(timeoutId);
    }
  }

  async _refreshState() {
    const state = await this._httpGet('/json/state');
    if (!this._isActive || !state || !this._state) {
      return;
    }

    this._lastTransport = 'HTTP';
    this._state.on = !!state.on;
    this._state.bri = Number.isFinite(state.bri) ? state.bri : this._state.bri;
    this._renderState();
  }

  async _setState(nextState) {
    if (!this._isActive) {
      return;
    }

    try {
      await this._httpPost('/json/state', nextState);
      this._lastTransport = 'HTTP';
      await this._refreshState();
    } catch (error) {
      this._setOfflineStatus('WLED: action failed');
      logError(error);
    }
  }

  _queueBrightnessApply(bri) {
    if (this._brightnessTimeoutId) {
      GLib.Source.remove(this._brightnessTimeoutId);
      this._brightnessTimeoutId = 0;
    }

    this._brightnessTimeoutId =
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 180, () => {
          this._brightnessTimeoutId = 0;
          this._setState({bri, on: true}).catch(logError);
          return GLib.SOURCE_REMOVE;
        });
  }

  async _setColor(rgb) {
    if (!this._isActive || !Array.isArray(rgb) || rgb.length !== 3) {
      return;
    }

    const safeRgb = rgb.map(v => Math.max(0, Math.min(255, Number(v) || 0)));
    await this._setState({
      on: true,
      seg: [{col: [safeRgb, [0, 0, 0], [0, 0, 0]]}],
    });
  }

  _renderState() {
    this._syncingToggle = true;
    this._toggleItem.setToggleState(this._state.on);
    this._syncingToggle = false;

    if (this._brightnessSlider) {
      this._syncingBrightness = true;
      this._brightnessSlider.value = this._state.bri / 255;
      this._syncingBrightness = false;
    }
    this._updateBrightnessLabel();
    this._statusItem.label.text =
        `WLED: ${this._state.on ? 'ON' : 'OFF'} | bri ${this._state.bri} | ${
            this._lastTransport}`;
  }

  _updateBrightnessLabel() {
    if (this._brightnessLabel && this._state) {
      this._brightnessLabel.text = `Brightness: ${this._state.bri}`;
    }
  }

  _normalizeUrl(input) {
    const value = input.trim().replace(/\/$/, '');
    if (!value) {
      return '';
    }

    if (value.startsWith('http://') || value.startsWith('https://')) {
      return value;
    }

    return `http://${value}`;
  }

  async _saveAddressAndRefresh() {
    if (!this._addressEntry || !this._settings) {
      return;
    }

    const normalized = this._normalizeUrl(this._addressEntry.get_text());
    if (!normalized) {
      this._setOfflineStatus('WLED: invalid address');
      return;
    }

    this._settings.set_string('wled-url', normalized);
    this._addressEntry.set_text(normalized);

    try {
      await this._refreshState();
    } catch (error) {
      this._setOfflineStatus('WLED: address saved, device offline');
      logError(error);
    }
  }

  _setOfflineStatus(text) {
    if (this._statusItem) {
      this._statusItem.label.text = text;
    }
  }
}
