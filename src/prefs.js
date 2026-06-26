import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class WledPreferences extends ExtensionPreferences {
  fillPreferencesWindow(window) {
    const settings = this.getSettings();

    window.set_default_size(640, 420);

    const builder = Gtk.Builder.new_from_file(`${this.path}/ui/prefs.ui`);
    const page = builder.get_object('prefs_page');
    window.add(page);

    const hostEntry = builder.get_object('host_entry');
    hostEntry.set_text(settings.get_string('wled-url'));
    hostEntry.connect('changed', entry => {
      settings.set_string('wled-url', entry.get_text().trim());
    });

    const timeoutSpin = builder.get_object('timeout_spin');
    timeoutSpin.set_value(settings.get_int('request-timeout-ms'));
    timeoutSpin.connect('value-changed', spin => {
      settings.set_int('request-timeout-ms', spin.get_value_as_int());
    });

    const briStepSpin = builder.get_object('brightness_step_spin');
    briStepSpin.set_value(settings.get_int('brightness-step'));
    briStepSpin.connect('value-changed', spin => {
      settings.set_int('brightness-step', spin.get_value_as_int());
    });

    const presetSpin = builder.get_object('preset_spin');
    presetSpin.set_value(settings.get_int('default-preset'));
    presetSpin.connect('value-changed', spin => {
      settings.set_int('default-preset', spin.get_value_as_int());
    });

    window.set_search_enabled(true);
  }
}
