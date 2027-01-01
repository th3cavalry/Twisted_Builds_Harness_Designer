// SPDX-License-Identifier: GPL-3.0-or-later
#include "WebShell.h"

#include <QAction>
#include <QApplication>
#include <QComboBox>
#include <QBoxLayout>
#include <QDialog>
#include <QDialogButtonBox>
#include <QScrollArea>
#include <QScroller>
#include <QDir>
#include <QDockWidget>
#include <QFontDatabase>
#include <QFormLayout>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QKeyEvent>
#include <QLineEdit>
#include <QMainWindow>
#include <QMenu>
#include <QMenuBar>
#include <QPainter>
#include <QPalette>
#include <QPixmap>
#include <QPointer>
#include <QScreen>
#include <QStackedWidget>
#include <QStatusBar>
#include <QTabBar>
#include <QTabWidget>
#include <QTimer>
#include <QToolBar>
#include <QWindow>

using namespace Qt::StringLiterals;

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

// A panel only as wide as what it shows now, not as its widest page.
void slim(QDockWidget *dock)
{
    for (QFormLayout *form : dock->findChildren<QFormLayout *>())
        form->setRowWrapPolicy(QFormLayout::WrapLongRows);
    for (QComboBox *box : dock->findChildren<QComboBox *>()) {
        box->setSizeAdjustPolicy(QComboBox::AdjustToMinimumContentsLengthWithIcon);
        box->setMinimumContentsLength(6);
    }
    for (QStackedWidget *stack : dock->findChildren<QStackedWidget *>()) {
        const auto fit = [stack](int current) {
            for (int i = 0; i < stack->count(); ++i) {
                const auto across = i == current ? QSizePolicy::Preferred : QSizePolicy::Ignored;
                stack->widget(i)->setSizePolicy(across, stack->widget(i)->sizePolicy().verticalPolicy());
            }
        };
        QObject::connect(stack, &QStackedWidget::currentChanged, stack, fit);
        fit(stack->currentIndex());
    }
}

// Phones: a panel takes the whole width instead of a side.
bool isNarrow(QMainWindow *window)
{
    return window->screen()->geometry().width() < 700;
}

// A small mark (10 x 6) for boxes and lists, as a file: style sheets take pictures only from files.
QString mark(const QString &name, const QString &color, const QPolygonF &line)
{
    const QString path = QDir::tempPath() + QStringLiteral("/%1-%2").arg(name, color.mid(1));
    for (int scale : {1, 2}) {
        QPixmap picture(QSize(10, 6) * scale);
        picture.fill(Qt::transparent);
        QPainter painter(&picture);
        painter.setRenderHint(QPainter::Antialiasing);
        painter.scale(scale, scale);
        painter.setPen(QPen(QColor(color), 1.5, Qt::SolidLine, Qt::RoundCap, Qt::RoundJoin));
        painter.drawPolyline(line);
        painter.end();
        picture.save(path + (scale == 2 ? QStringLiteral("@2x.png") : QStringLiteral(".png")));
    }
    return path + QStringLiteral(".png");
}

QTabWidget *tabsOf(QMainWindow *window)
{
    return qobject_cast<QTabWidget *>(window->centralWidget());
}

} // namespace

void styleShell(QMainWindow *window, bool dark)
{
    const QString line = dark ? QStringLiteral("#3a3e45") : QStringLiteral("#d5dadf");
    const QString field = dark ? QStringLiteral("#1b1d21") : QStringLiteral("#ffffff");
    const QString panel = dark ? QStringLiteral("#24262b") : QStringLiteral("#ffffff");
    const QString soft = dark ? QStringLiteral("#2e3137") : QStringLiteral("#eef1f3");
    const QString quiet = dark ? QStringLiteral("#a3adb6") : QStringLiteral("#58626b");
    const QString ink = dark ? QStringLiteral("#e6e8eb") : QStringLiteral("#20262b");
    const QString blue = dark ? QStringLiteral("#7aa7f7") : QStringLiteral("#1f5fd6");
    const QString down = mark(u"down"_s, quiet, {{1.5, 1}, {5, 4.5}, {8.5, 1}});
    const QString up = mark(u"up"_s, quiet, {{1.5, 5}, {5, 1.5}, {8.5, 5}});
    const QString tick = mark(u"tick"_s, u"#ffffff"_s, {{1.8, 2.8}, {4, 5}, {8, 1}});
    QString style = QStringLiteral(
        "* { font-family: \"@family\"; }"
        "QMainWindow, QDialog, QTabWidget, QStackedWidget { background: @panel; }"
        "QMainWindow::separator { background: @line; width: 1px; height: 1px; }"
        "QToolBar { border: 0; padding: 0; margin: 0; }"
        "QDockWidget > QWidget, QScrollArea, QScrollArea > QWidget > QWidget { background: @panel; }"
        "QComboBox { combobox-popup: 0; } QComboBox QAbstractItemView { background: @field; color: @ink; selection-background-color: #1f5fd6; selection-color: white; }"
        "QLineEdit, QComboBox, QAbstractSpinBox, QPlainTextEdit, QTextEdit { background: @field; border: 1px solid @line; border-radius: 4px; padding: 4px 6px; }"
        "QLineEdit:focus, QComboBox:focus, QAbstractSpinBox:focus, QPlainTextEdit:focus, QTextEdit:focus { border: 1px solid @blue; }"
        "QLineEdit:disabled, QComboBox:disabled, QAbstractSpinBox:disabled { background: @panel; }"
        "QComboBox::drop-down { border: 0; width: 22px; }"
        "QComboBox::down-arrow, QAbstractSpinBox::down-arrow { image: url(@down); width: 10px; height: 6px; }"
        "QAbstractSpinBox::up-arrow { image: url(@up); width: 10px; height: 6px; }"
        "QAbstractSpinBox::up-button, QAbstractSpinBox::down-button { border: 0; width: 20px; background: transparent; }"
        "QAbstractSpinBox::up-button:hover, QAbstractSpinBox::down-button:hover { background: @soft; }"
        "QAbstractItemView QLineEdit, QAbstractItemView QComboBox, QAbstractItemView QAbstractSpinBox, QGraphicsView QLineEdit { border-radius: 0; padding: 0 2px; }"
        "QPushButton { background: @soft; border: 0; border-radius: 4px; padding: 6px 12px; }"
        "QPushButton:hover, QPushButton:focus { background: @line; }"
        "QPushButton:disabled { color: @quiet; }"
        "QPushButton:default { background: #1f5fd6; color: #ffffff; }"
        "QCheckBox::indicator { width: 14px; height: 14px; border: 1px solid @quiet; border-radius: 3px; background: @field; }"
        "QCheckBox::indicator:checked { background: #1f5fd6; border-color: #1f5fd6; image: url(@tick); }"
        "QCheckBox::indicator:disabled { border-color: @line; }"
        "QGroupBox { border: 0; border-top: 1px solid @line; margin-top: 24px; padding-top: 6px; font-weight: 600; }"
        "QGroupBox::title { subcontrol-origin: margin; left: 0; top: 4px; }"
        "QTabWidget::pane { border: 0; border-top: 1px solid @line; }"
        "QTabBar { background: transparent; }"
        "QTabBar::tab { background: transparent; color: @quiet; border: 0; border-bottom: 2px solid transparent; padding: 6px 12px; }"
        "QTabBar::tab:hover { color: @ink; }"
        "QTabBar::tab:selected { color: @ink; border-bottom: 2px solid @blue; }"
        "QTabBar QToolButton { background: @soft; border: 0; }"
        "QMenu { background: @panel; border: 1px solid @line; padding: 5px; }"
        "QMenu::item { padding: 6px 26px 6px 24px; border-radius: 4px; }"
        "QMenu::item:selected { background: @soft; color: @ink; }"
        "QMenu::item:disabled { color: @quiet; }"
        "QMenu::separator { height: 1px; background: @line; margin: 5px 4px; }"
        "QHeaderView::section { background: @soft; border: 0; border-right: 1px solid @line; padding: 5px; }"
        "QTableView, QListView, QTreeView { border: 1px solid @line; gridline-color: @line; }"
        "QScrollBar:vertical { background: transparent; width: 10px; margin: 0; }"
        "QScrollBar:horizontal { background: transparent; height: 10px; margin: 0; }"
        "QScrollBar::handle { background: @line; border-radius: 4px; min-height: 28px; min-width: 28px; margin: 1px; }"
        "QScrollBar::add-line, QScrollBar::sub-line { width: 0; height: 0; }"
        "QScrollBar::add-page, QScrollBar::sub-page { background: transparent; }");
    const std::pair<QLatin1StringView, QString> values[] = {
        {"@family"_L1, QApplication::font().family()}, {"@line"_L1, line}, {"@field"_L1, field}, {"@panel"_L1, panel},
        {"@soft"_L1, soft}, {"@quiet"_L1, quiet}, {"@ink"_L1, ink}, {"@blue"_L1, blue}, {"@down"_L1, down}, {"@up"_L1, up}, {"@tick"_L1, tick}};
    for (const auto &[name, value] : values)
        style.replace(name, value);
    window->setStyleSheet(style);
}

// How the app's own window looks before the page takes over, to be able to go back to it.
struct Original {
    QFont font;
    QByteArray arrangement;
};
static Original g_original;
static QFont g_pageFont;

// The window's own menus, toolbars, tabs, status bar and panels: the page has its own of each.
static void showOwnParts(QMainWindow *window, bool shown)
{
    // Not hidden: a hidden menu bar has no shortcuts, and which toolbar the app shows says which tools fit the current tab.
    const auto flat = [shown](QWidget *widget) {
        widget->setMinimumHeight(0);
        widget->setMaximumHeight(shown ? QWIDGETSIZE_MAX : 0);
    };
    flat(window->menuBar());
    for (QToolBar *bar : window->findChildren<QToolBar *>())
        flat(bar);
    window->statusBar()->setVisible(shown);
    if (QTabWidget *tabs = tabsOf(window)) {
        tabs->tabBar()->setVisible(shown);
        if (QWidget *corner = tabs->cornerWidget(Qt::TopRightCorner))
            corner->setVisible(shown);
    }
    for (QDockWidget *dock : window->findChildren<QDockWidget *>()) {
        QWidget *title = dock->titleBarWidget();
        dock->setTitleBarWidget(shown ? nullptr : new QWidget(dock));
        delete title;
        if (!shown)
            dock->hide();
    }
}

// Every part in the app's own colors of now, not in those a style sheet or the other theme left it.
void takeAppColors(QMainWindow *window)
{
    for (QWidget *widget : QList<QWidget *>{window} + window->findChildren<QWidget *>())
        widget->setPalette(QPalette());
}

void shellOriginal(QMainWindow *window, bool on)
{
    if (on) {
        window->setStyleSheet(QString());
        QApplication::setFont(g_original.font);
        // Taking a style sheet away leaves its colors and font behind in what was styled. Bold titles stay bold.
        for (QWidget *widget : QList<QWidget *>{window} + window->findChildren<QWidget *>()) {
            QFont font = widget->font();
            font.setResolveMask(font.resolveMask() & ~QFont::FamiliesResolved);
            widget->setFont(font);
        }
        takeAppColors(window);
        showOwnParts(window, true);
        window->restoreState(g_original.arrangement);
    } else {
        g_original.arrangement = window->saveState(); // as the person left it
        QApplication::setFont(g_pageFont);
        showOwnParts(window, false);
    }
}

void startShell(QMainWindow *window, const QByteArray &font)
{
    g_original = {QApplication::font(), window->saveState()};
    if (!font.isEmpty()) {
        const QStringList families =
            QFontDatabase::applicationFontFamilies(QFontDatabase::addApplicationFontFromData(font));
        // In points: the app works its text sizes out from them.
        if (!families.isEmpty())
            QApplication::setFont(QFont(families.constFirst(), 11));
    }
    g_pageFont = QApplication::font();
    adopt(window, window->menuBar()->actions());
    showOwnParts(window, false);
    if (QTabWidget *tabs = tabsOf(window))
        tabs->setMinimumSize(1, 1);
    // A set minimum lets the window get as small as the page, whatever its contents would like.
    window->setMinimumSize(1, 1);
    for (QDockWidget *dock : window->findChildren<QDockWidget *>())
        dock->setMinimumSize(1, 1);
    if (auto *properties = window->findChild<QDockWidget *>(QStringLiteral("propertiesDock"))) {
        slim(properties);
        window->resizeDocks({properties}, {400}, Qt::Horizontal);
    }
}

static void makeScrollable(QDialog *dialog)
{
    // A window that cannot get small enough scrolls instead, with its buttons always in view.
    auto *inside = qobject_cast<QBoxLayout *>(dialog->layout());
    if (!inside || dialog->findChild<QScrollArea *>(QStringLiteral("phoneScroll")))
        return;
    const QMargins edge = inside->contentsMargins();
    auto *buttons = dialog->findChild<QDialogButtonBox *>(Qt::FindDirectChildrenOnly);
    if (buttons)
        inside->removeWidget(buttons);
    QWidget *focused = dialog->focusWidget();
    auto *page = new QWidget;
    page->setLayout(inside); // takes the widgets along
    auto *scroll = new QScrollArea;
    scroll->setObjectName(QStringLiteral("phoneScroll"));
    scroll->setFrameShape(QFrame::NoFrame);
    scroll->setWidgetResizable(true);
    scroll->setWidget(page);
    auto *outside = new QVBoxLayout(dialog);
    outside->setContentsMargins(0, 0, 0, 0);
    outside->addWidget(scroll, 1);
    if (buttons) {
        auto *foot = new QHBoxLayout;
        foot->setContentsMargins(edge);
        foot->addWidget(buttons);
        outside->addLayout(foot);
    }
    dialog->setMinimumSize(1, 1);
    QScroller::grabGesture(scroll->viewport(), QScroller::TouchGesture);
    if (focused)
        focused->setFocus();
}

void keepDialogsOnScreen(QApplication *app)
{
    // The app's windows are laid out for a computer; on a phone they would run off the screen.
    class Fitter : public QObject
    {
    public:
        using QObject::QObject;
        bool eventFilter(QObject *object, QEvent *event) override
        {
            // Enter in an open drop-down list chooses there. It must not go on to press OK in the window behind.
            if (event->type() == QEvent::Hide && object->inherits("QComboBoxPrivateContainer")) {
                m_listClosed = true;
                QTimer::singleShot(150, this, [this] { m_listClosed = false; });
            }
            if (m_listClosed && event->type() == QEvent::KeyPress) {
                const int key = static_cast<QKeyEvent *>(event)->key();
                if (key == Qt::Key_Return || key == Qt::Key_Enter || key == Qt::Key_Escape)
                    return true;
            }
            auto *dialog = event->type() == QEvent::Show ? qobject_cast<QDialog *>(object) : nullptr;
            if (dialog && dialog->isWindow()) {
                QTimer::singleShot(0, dialog, [dialog] {
                    const QMargins frame = dialog->windowHandle() ? dialog->windowHandle()->frameMargins() : QMargins();
                    const QRect room = dialog->screen()->geometry().marginsRemoved(frame + 4);
                    const QSize least = dialog->minimumSizeHint().expandedTo(dialog->minimumSize());
                    if (least.width() > room.width() || least.height() > room.height())
                        makeScrollable(dialog);
                    const QRect now = dialog->geometry();
                    if (room.contains(now))
                        return;
                    const QSize size = now.size().boundedTo(room.size()).expandedTo(dialog->minimumSizeHint().boundedTo(room.size()));
                    dialog->setGeometry(QRect(QPoint(std::max(room.left(), std::min(now.left(), room.right() + 1 - size.width())),
                                                     std::max(room.top(), std::min(now.top(), room.bottom() + 1 - size.height()))), size));
                });
            }
            return QObject::eventFilter(object, event);
        }

    private:
        bool m_listClosed = false;
    };
    app->installEventFilter(new Fitter(app));
}

void shellFit(QMainWindow *window)
{
    const QRect room = window->screen()->geometry();
    if (window->geometry() != room)
        window->setGeometry(room);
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
    if (auto *dock = window->findChild<QDockWidget *>(QString::fromUtf8(name))) {
        dock->setVisible(shown);
        if (shown && isNarrow(window))
            window->resizeDocks({dock}, {window->width()}, Qt::Horizontal);
    }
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
