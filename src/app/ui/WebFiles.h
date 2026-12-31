// SPDX-License-Identifier: GPL-3.0-or-later
// Browser build only: files go in by upload and out by download.
#pragma once
#ifdef Q_OS_WASM
#include <emscripten.h>
#include <QByteArray>
#include <QDir>
#include <QFile>
#include <QFileDialog>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QPointer>
#include <QRegularExpression>
#include <QString>
#include <QStringList>
#include <QTimer>
#include <cstdlib>
#include <functional>
#include <vector>

#include "model/Harness.h"

namespace tbh::app::web {

// A path in the page's in-memory file system.
inline QString scratchPath(const QString &fileName)
{
    const QString folder = QStringLiteral("/tmp/web-files");
    QDir().mkpath(folder);
    return folder + u'/' + QFileInfo(fileName).fileName();
}

// Where the cavities of each connector sit, worked out by the page (web/faces.js) for
// print/PlugFace.h. Empty if the page has no answer.
inline QJsonObject plugFaces(const std::vector<Connector> &connectors)
{
    QJsonArray list;
    for (const Connector &c : connectors) {
        QJsonArray pins;
        for (const Pin &p : c.pins)
            pins.append(QJsonObject{{QStringLiteral("label"), p.label}});
        list.append(QJsonObject{{QStringLiteral("id"), c.id}, {QStringLiteral("partNumber"), c.partNumber},
                                {QStringLiteral("face"), c.extra[u"face"]}, {QStringLiteral("pins"), pins}});
    }
    const QByteArray asked = QJsonDocument(list).toJson(QJsonDocument::Compact);
    char *answer = static_cast<char *>(EM_ASM_PTR(
        {
            try {
                return stringToNewUTF8(window.tbhFaces ? window.tbhFaces(UTF8ToString($0)) : "");
            } catch (e) {
                return stringToNewUTF8("");
            }
        },
        asked.constData()));
    const QJsonObject faces = QJsonDocument::fromJson(QByteArray(answer)).object();
    std::free(answer);
    return faces;
}

inline bool download(const QString &path)
{
    QFile file(path);
    if (!file.open(QIODevice::ReadOnly))
        return false;
    // A plain download. QFileDialog::saveFileContent() opens a file picker in some browsers and
    // does not say when it is cancelled, so unsaved work would be taken for saved.
    const QByteArray data = file.readAll();
    const QByteArray name = QFileInfo(path).fileName().toUtf8();
    EM_ASM(
        {
            const link = document.createElement("a");
            link.href = URL.createObjectURL(new Blob([HEAPU8.slice($0, $0 + $1)]));
            link.download = UTF8ToString($2);
            link.click();
            setTimeout(function() { URL.revokeObjectURL(link.href); }, 60000);
        },
        data.constData(), int(data.size()), name.constData());
    return true;
}

// Asks for a file; `use` gets the path of a copy of it once one is chosen, unless `context`
// is gone by then. `filter` is as for QFileDialog. Not QFileDialog::getOpenFileContent(): its
// answer never arrives while a dialog is open. Here the page puts the file in place and a
// timer, which runs in any dialog's event loop, notices.
inline void upload(QWidget *context, const QString &filter, std::function<void(const QString &path)> use)
{
    QStringList suffixes;
    static const QRegularExpression pattern(QStringLiteral("\\*(\\.\\w+)"));
    for (auto it = pattern.globalMatch(filter); it.hasNext();)
        suffixes << it.next().captured(1);
    if (filter.contains(QStringLiteral("(*)")))
        suffixes.clear();
    const QByteArray accept = suffixes.join(u',').toUtf8();
    const QByteArray folder = QFileInfo(scratchPath(QStringLiteral("x"))).path().toUtf8();
    EM_ASM(
        {
            const upload = ({ path: "", done: false });
            window.tbhUpload = upload;
            const input = document.createElement("input");
            input.type = "file";
            input.accept = UTF8ToString($0);
            const folder = UTF8ToString($1);
            input.oncancel = function() { upload.done = true; };
            input.onchange = function() {
                const file = input.files[0];
                if (!file) return;
                file.arrayBuffer().then(function(data) {
                    const path = folder + "/" + file.name;
                    FS.writeFile(path, new Uint8Array(data));
                    upload.path = path;
                }).catch(function(e) { alert("The file could not be read: " + e.message); })
                  .finally(function() { upload.done = true; });
            };
            input.click();
        },
        accept.constData(), folder.constData());

    static QPointer<QTimer> waiting; // one picker at a time: a new one replaces the last
    delete waiting;
    waiting = new QTimer(context);
    QObject::connect(waiting, &QTimer::timeout, context, [context, timer = waiting.data(), use = std::move(use)] {
        if (!EM_ASM_INT({ return window.tbhUpload.done; }))
            return;
        char *chosen = static_cast<char *>(EM_ASM_PTR({ return stringToNewUTF8(window.tbhUpload.path); }));
        const QString path = QString::fromUtf8(chosen);
        free(chosen);
        timer->stop();
        timer->deleteLater();
        // Queued: the browser runs timers outside the event loop of an open dialog, and a dialog
        // `use` opened from there would freeze the app.
        if (!path.isEmpty())
            QMetaObject::invokeMethod(context, [use, path] { use(path); }, Qt::QueuedConnection);
    });
    waiting->start(150);
}

// Makes the browser ask before the tab is closed or reloaded while there are unsaved changes.
// The flag lives in JavaScript, so the browser never has to call back into the program.
inline void setUnsaved(bool unsaved)
{
    EM_ASM(
        {
            if (!window.tbhGuarded) {
                window.tbhGuarded = true;
                window.addEventListener("beforeunload", function(event) {
                    if (window.tbhUnsaved) {
                        event.preventDefault();
                        event.returnValue = true;
                    }
                });
            }
            window.tbhUnsaved = !!$0;
        },
        int(unsaved));
}

} // namespace tbh::app::web
#endif
