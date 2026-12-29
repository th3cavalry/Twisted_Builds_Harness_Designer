// SPDX-License-Identifier: GPL-3.0-or-later
#include "WebShell.h"

#include <QAction>
#include <QApplication>
#include <QDockWidget>
#include <QFontDatabase>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QLineEdit>
#include <QMainWindow>
#include <QMenu>
#include <QMenuBar>
#include <QPointer>
#include <QStatusBar>
#include <QTabBar>
#include <QTabWidget>
#include <QToolBar>
#include <QWindow>

namespace tbh::app::web {
namespace {

// Actions by the id given to the page; ids stay the same for as long as the action exists.
QList<QPointer<QAction>> g_actions;

int idOf(QAction *action)
{
    qsizetype id = g_actions.indexOf(action);
    if (id < 0) {
        id = g_actions.size();
        g_actions.append(action);
    }
    return int(id);
}

QString plain(QString text)
{
    // "&File" and "Save &As..."; "&&" is a real ampersand.
    text.replace(QStringLiteral("&&"), QStringLiteral("\x01"));
    text.remove(u'&');
    return text.replace(u'\x01', u'&');
}

QJsonArray itemsOf(const QList<QAction *> &actions)
{
    QJsonArray items;
    for (QAction *action : actions) {
        if (!action->isVisible())
            continue;
        QJsonObject item{{QStringLiteral("text"), plain(action->text())}};
        if (action->isSeparator()) {
            item.insert(QStringLiteral("line"), true);
        } else if (QMenu *menu = action->menu()) {
            emit menu->aboutToShow(); // some menus fill themselves then
            item.insert(QStringLiteral("items"), itemsOf(menu->actions()));
        } else {
            item.insert(QStringLiteral("id"), idOf(action));
            item.insert(QStringLiteral("on"), action->isEnabled());
            if (!action->shortcut().isEmpty())
                item.insert(QStringLiteral("keys"), action->shortcut().toString(QKeySequence::NativeText));
            if (action->isCheckable())
                item.insert(QStringLiteral("checked"), action->isChecked());
        }
        items.append(item);
    }
    return items;
}

// Shortcuts of a hidden menu bar do not work, so the window gets the actions itself.
void adopt(QMainWindow *window, const QList<QAction *> &actions)
{
    for (QAction *action : actions) {
        if (QMenu *menu = action->menu())
            adopt(window, menu->actions());
        else if (!action->isSeparator())
            window->addAction(action);
    }
}

// After a press on the page: the keyboard goes back to the drawing.
void takeKeys(QMainWindow *window)
{
    if (QWindow *handle = window->windowHandle())
        handle->requestActivate();
}

QTabWidget *tabsOf(QMainWindow *window)
{
    return qobject_cast<QTabWidget *>(window->centralWidget());
}

} // namespace

void startShell(QMainWindow *window, const QByteArray &font, bool dark)
{
    QString family = QApplication::font().family();
    if (!font.isEmpty()) {
        const int id = QFontDatabase::addApplicationFontFromData(font);
        const QStringList families = QFontDatabase::applicationFontFamilies(id);
        if (!families.isEmpty()) {
            family = families.constFirst();
            QFont all(family);
            all.setPixelSize(14);
            QApplication::setFont(all);
        }
    }
    adopt(window, window->menuBar()->actions());
    window->menuBar()->setFixedHeight(0);
    window->statusBar()->hide();
    // Not hidden: which one the app shows says which tools fit the current tab.
    for (QToolBar *bar : window->findChildren<QToolBar *>())
        bar->setFixedHeight(0);
    if (QTabWidget *tabs = tabsOf(window)) {
        tabs->tabBar()->hide();
        if (QWidget *corner = tabs->cornerWidget(Qt::TopRightCorner))
            corner->hide();
    }
    for (QDockWidget *dock : window->findChildren<QDockWidget *>()) {
        dock->setTitleBarWidget(new QWidget(dock));
        dock->setVisible(dock->objectName() == QLatin1StringView("propertiesDock"));
    }
    const QString line = dark ? QStringLiteral("#3b4148") : QStringLiteral("#d5dadf");
    const QString field = dark ? QStringLiteral("#1b1f23") : QStringLiteral("#ffffff");
    const QString panel = dark ? QStringLiteral("#24292e") : QStringLiteral("#ffffff");
    const QString soft = dark ? QStringLiteral("#2f353b") : QStringLiteral("#eef1f3");
    window->setStyleSheet(QStringLiteral(
        "* { font-family: \"%5\"; font-size: 14px; }"
        "QMainWindow { background: %3; }"
        "QMainWindow::separator { background: %1; width: 1px; height: 1px; }"
        "QToolBar { border: 0; padding: 0; margin: 0; }"
        "QDockWidget > QWidget, QDockWidget QScrollArea, QDockWidget QScrollArea > QWidget > QWidget { background: %3; }"
        "QDockWidget QLineEdit, QDockWidget QComboBox, QDockWidget QSpinBox, QDockWidget QDoubleSpinBox,"
        "QDockWidget QPlainTextEdit, QDockWidget QTextEdit { background: %2; border: 1px solid %1; border-radius: 4px; padding: 4px 6px; }"
        "QDockWidget QLineEdit:focus, QDockWidget QComboBox:focus, QDockWidget QSpinBox:focus,"
        "QDockWidget QDoubleSpinBox:focus, QDockWidget QPlainTextEdit:focus { border: 1px solid #1f5fd6; }"
        "QDockWidget QPushButton { background: %4; border: 0; border-radius: 4px; padding: 6px 10px; }"
        "QDockWidget QPushButton:hover { background: %1; }"
        "QDockWidget QGroupBox { border: 0; border-top: 1px solid %1; margin-top: 22px; padding-top: 6px; font-weight: 600; }"
        "QDockWidget QGroupBox::title { subcontrol-origin: margin; left: 0; top: 4px; }"
        "QHeaderView::section { background: %4; border: 0; border-right: 1px solid %1; padding: 5px; }"
        "QTableView { border: 1px solid %1; gridline-color: %1; }"
        "QScrollBar:vertical { background: transparent; width: 10px; margin: 0; }"
        "QScrollBar:horizontal { background: transparent; height: 10px; margin: 0; }"
        "QScrollBar::handle { background: %1; border-radius: 4px; min-height: 28px; min-width: 28px; margin: 1px; }"
        "QScrollBar::add-line, QScrollBar::sub-line { width: 0; height: 0; }"
        "QScrollBar::add-page, QScrollBar::sub-page { background: transparent; }").arg(line, field, panel, soft, family));
    if (auto *properties = window->findChild<QDockWidget *>(QStringLiteral("propertiesDock")))
        window->resizeDocks({properties}, {420}, Qt::Horizontal);
}

QByteArray shellState(QMainWindow *window, bool withMenus)
{
    QJsonObject state;
    if (withMenus) {
        QJsonArray menus;
        for (QAction *action : window->menuBar()->actions()) {
            if (QMenu *menu = action->menu()) {
                emit menu->aboutToShow();
                menus.append(QJsonObject{{QStringLiteral("text"), plain(action->text())}, {QStringLiteral("items"), itemsOf(menu->actions())}});
            }
        }
        state.insert(QStringLiteral("menus"), menus);
    }
    QJsonArray tools;
    for (QToolBar *bar : window->findChildren<QToolBar *>()) {
        if (!bar->isVisibleTo(window))
            continue;
        for (const QJsonValue &item : itemsOf(bar->actions())) {
            if (!item[QStringLiteral("text")].toString().isEmpty() || item[QStringLiteral("line")].toBool())
                tools.append(item);
        }
    }
    state.insert(QStringLiteral("tools"), tools);
    if (QTabWidget *tabs = tabsOf(window)) {
        QJsonArray names;
        for (int i = 0; i < tabs->count(); ++i)
            names.append(tabs->tabText(i));
        state.insert(QStringLiteral("tabs"), names);
        state.insert(QStringLiteral("tab"), tabs->currentIndex());
    }
    for (QDockWidget *dock : window->findChildren<QDockWidget *>())
        state.insert(dock->objectName(), QJsonObject{{QStringLiteral("title"), dock->windowTitle()}, {QStringLiteral("shown"), dock->isVisibleTo(window)}});
    state.insert(QStringLiteral("status"), window->statusBar()->currentMessage());
    state.insert(QStringLiteral("busy"), QApplication::activeModalWidget() != nullptr);
    return QJsonDocument(state).toJson(QJsonDocument::Compact);
}

void shellPress(QMainWindow *window, int id)
{
    if (id < 0 || id >= g_actions.size() || QApplication::activeModalWidget())
        return;
    // Queued: an action may open a dialog, which has to run from the app's own event loop.
    if (QAction *action = g_actions[id])
        QMetaObject::invokeMethod(window, [window, action = QPointer<QAction>(action)] {
            takeKeys(window);
            if (action)
                action->trigger();
        }, Qt::QueuedConnection);
}

void shellTab(QMainWindow *window, int index)
{
    if (QTabWidget *tabs = tabsOf(window); tabs && index >= 0 && index < tabs->count())
        tabs->setCurrentIndex(index);
    takeKeys(window);
}

void shellPanel(QMainWindow *window, const QByteArray &name, bool shown)
{
    if (auto *dock = window->findChild<QDockWidget *>(QString::fromUtf8(name)))
        dock->setVisible(shown);
}

void shellFind(QMainWindow *window, const QByteArray &text)
{
    for (QToolBar *bar : window->findChildren<QToolBar *>()) {
        if (auto *box = bar->findChild<QLineEdit *>()) {
            box->setText(QString::fromUtf8(text));
            if (!text.isEmpty())
                emit box->returnPressed();
        }
    }
}

} // namespace tbh::app::web
