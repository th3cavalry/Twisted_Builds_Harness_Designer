// SPDX-License-Identifier: GPL-3.0-or-later
#include "Portable.h"
#include "Translations.h"
#include "ui/MainWindow.h"
#ifdef Q_OS_WASM
#include "ui/WebBridge.h"
#include "ui/WebShell.h"
#endif
#include "ui/theme/Theme.h"

#include <QApplication>
#include <QCommandLineParser>
#include <QIcon>
#include <QMessageBox>
#include <QTimer>

int main(int argc, char *argv[])
{
    #ifdef Q_OS_WASM
    QApplication &app = *new QApplication(argc, argv);
#else
    QApplication app(argc, argv);
#endif
    QApplication::setOrganizationName(QStringLiteral("Twisted Builds"));
    QApplication::setApplicationName(QStringLiteral("Harness Designer"));
#ifdef Q_OS_WASM
    QApplication::setApplicationDisplayName(QStringLiteral("Loomwerks"));
    tbh::app::web::keepDialogsOnScreen(&app);
#else
    QApplication::setApplicationDisplayName(QStringLiteral("Twisted Builds Harness Designer"));
#endif
    QApplication::setApplicationVersion(QStringLiteral(TBH_APP_VERSION));
    // Run from the USB stick (portable.ini or portable-data/ beside the program): before
    // anything reads the settings.
    const tbh::app::portable::Setup portableSetup = tbh::app::portable::detect(tbh::app::portable::programFolder());
    tbh::app::portable::apply(portableSetup);
#ifdef Q_OS_WASM
    QApplication::setWindowIcon(QIcon(QStringLiteral(":/icons/loomwerks.png")));
#elif !defined(Q_OS_MACOS)
    // macOS takes the Dock icon from the bundle's .icns instead.
    QApplication::setWindowIcon(QIcon(QStringLiteral(":/icons/twisted-harness-designer.png")));
#endif
    tbh::app::installTranslators(app);

    QCommandLineParser parser;
    parser.addHelpOption();
    parser.addVersionOption();
    parser.addPositionalArgument(QStringLiteral("file"),
                                 QApplication::translate("main", "Harness file to open."));
    parser.process(app);

#ifdef Q_OS_WASM
    // exec() unwinds main() in the browser; heap objects survive that.
    tbh::app::Theme &theme = *new tbh::app::Theme;
    tbh::app::MainWindow &window = *new tbh::app::MainWindow(&theme);
#else
    tbh::app::Theme theme;
    tbh::app::MainWindow window(&theme);
#endif
    window.show();
#ifdef Q_OS_WASM
    tbh::app::web::installBridge(&window, &theme);
#endif
    if (const QString warning = tbh::app::portable::fallbackWarning(portableSetup); !warning.isEmpty()) {
        QTimer::singleShot(0, &window, [&window, warning] {
            QMessageBox::warning(&window, QApplication::translate("main", "Portable Mode Is Off"), warning);
        });
    }
    if (!parser.positionalArguments().isEmpty())
        window.openFile(parser.positionalArguments().constFirst());
    return app.exec();
}
