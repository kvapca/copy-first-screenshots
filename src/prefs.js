// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

// SPDX-License-Identifier: GPL-2.0-or-later

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const FEEDBACK_OPTIONS = [
    ['notification', 'GNOME Notification',
        'The standard “Screenshot captured” notification'],
    ['bubble', 'Small Bubble',
        'A short “Copied to clipboard” bubble, like the volume indicator'],
    ['none', 'None', 'No feedback'],
];

export default class CopyFirstScreenshotsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;

        const group = new Adw.PreferencesGroup({
            title: 'Feedback',
            description: 'What to show after a screenshot',
        });

        const checks = new Map();
        let first = null;
        for (const [value, title, subtitle] of FEEDBACK_OPTIONS) {
            const check = new Gtk.CheckButton({group: first, valign: Gtk.Align.CENTER});
            first ??= check;
            check.connect('toggled', () => {
                if (check.active && settings.get_string('feedback') !== value)
                    settings.set_string('feedback', value);
            });
            checks.set(value, check);

            const row = new Adw.ActionRow({title, subtitle, activatable_widget: check});
            row.add_prefix(check);
            group.add(row);
        }

        const sync = () => {
            const check = checks.get(settings.get_string('feedback'));
            if (check)
                check.active = true;
        };
        settings.connect('changed::feedback', sync);
        sync();

        const page = new Adw.PreferencesPage();
        page.add(group);
        window.add(page);
        window.set_default_size(560, 340);
    }
}
